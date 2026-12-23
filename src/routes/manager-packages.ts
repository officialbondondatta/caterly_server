import { Router } from "express"
import { ObjectId } from "mongodb"
import { collection } from "../config/db.js"
import { verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { parse } from "../utils/validate.js"
import { packageSchema, toMenuItems } from "../validators/package.js"
import { cardProjection, withCategory } from "../services/packages.js"
import { z } from "zod"

export const managerPackagesRouter = Router()

const { businessName: _omit, ...baseCard } = cardProjection
const managerCardProjection = { ...baseCard, updatedAt: 1 }
managerPackagesRouter.use(verifyToken, verifyManager)

async function assertCategory(categoryId: string) {
  const categories = await collection("categories")
  const _id = new ObjectId(categoryId)
  if (!(await categories.findOne({ _id }, { projection: { _id: 1 } }))) {
    throw ApiError.badRequest("Choose a valid category.", { categoryId: "Choose a valid category." })
  }
  return _id
}

// Every query is scoped to the logged-in manager, so one manager can never touch another's packages.
function ownPackage(req: { params: { id?: string }; user?: { id: string } }) {
  return {
    _id: toObjectId(req.params.id, "package id"),
    managerId: new ObjectId(req.user!.id),
    isArchived: false,
  }
}

managerPackagesRouter.get("/", async (req, res) => {
  const packages = await collection("packages")
  const items = await packages
    .aggregate([
      { $match: { managerId: new ObjectId(req.user!.id), isArchived: req.query.archived === "true" } },
      { $sort: { createdAt: -1 } },
      ...withCategory,
      { $project: managerCardProjection },
    ])
    .toArray()
  res.json({ packages: items })
})

managerPackagesRouter.get("/:id", async (req, res) => {
  const packages = await collection("packages")
  const [item] = await packages
    .aggregate([{ $match: ownPackage(req) }, ...withCategory])
    .toArray()
  if (!item) throw ApiError.notFound("Package not found.")
  res.json({ package: item })
})

managerPackagesRouter.post("/", async (req, res) => {
  const data = parse(packageSchema, req.body)
  const categoryId = await assertCategory(data.categoryId)
  const now = new Date()
  const doc = {
    ...data,
    categoryId,
    managerId: new ObjectId(req.user!.id),
    menuItems: toMenuItems(data.menuItems),
    isAvailable: true,
    isVisible: true,
    isFeatured: false,
    isArchived: false,
    bookingCount: 0,
    rating: { average: 0, count: 0 },
    createdAt: now,
    updatedAt: now,
  }
  const packages = await collection("packages")
  const { insertedId } = await packages.insertOne(doc)
  res.status(201).json({ message: "Package created.", package: { _id: insertedId, ...doc } })
})

// Full edit, including the menu. Price changes only affect new bookings; existing bookings keep their own copy.
managerPackagesRouter.patch("/:id", async (req, res) => {
  const filter = ownPackage(req)
  const data = parse(packageSchema, req.body)
  const categoryId = await assertCategory(data.categoryId)
  const packages = await collection("packages")
  const updated = await packages.findOneAndUpdate(
    filter,
    { $set: { ...data, categoryId, menuItems: toMenuItems(data.menuItems), updatedAt: new Date() } },
    { returnDocument: "after" }
  )
  if (!updated) throw ApiError.notFound("Package not found.")
  res.json({ message: "Package updated.", package: updated })
})

managerPackagesRouter.patch("/:id/availability", async (req, res) => {
  const { isAvailable } = parse(z.object({ isAvailable: z.boolean() }), req.body)
  const packages = await collection("packages")
  const updated = await packages.findOneAndUpdate(
    ownPackage(req),
    { $set: { isAvailable, updatedAt: new Date() } },
    { returnDocument: "after", projection: { isAvailable: 1 } }
  )
  if (!updated) throw ApiError.notFound("Package not found.")
  res.json({
    message: isAvailable ? "Package is open for bookings." : "Package is paused for new bookings.",
    package: updated,
  })
})

// Packages with booking history are archived, not deleted, so past bookings still show their package.
managerPackagesRouter.delete("/:id", async (req, res) => {
  const filter = ownPackage(req)
  const packages = await collection("packages")
  const bookings = await collection("bookings")
  const existing = await packages.findOne(filter, { projection: { _id: 1 } })
  if (!existing) throw ApiError.notFound("Package not found.")

  if (await bookings.countDocuments({ packageId: existing._id }, { limit: 1 })) {
    await packages.updateOne(filter, {
      $set: { isArchived: true, isAvailable: false, isFeatured: false, archivedAt: new Date(), updatedAt: new Date() },
    })
    res.json({ message: "Package removed. It stays in past booking records.", archived: true })
    return
  }

  await packages.deleteOne(filter)
  res.json({ message: "Package deleted.", archived: false })
})
