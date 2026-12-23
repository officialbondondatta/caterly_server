import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { packageSchema, toMenuItems } from "../validators/package.js"
import { cardProjection, removePackage, withCategory, withManager } from "../services/packages.js"

export const adminPackagesRouter = Router()
adminPackagesRouter.use(verifyToken, verifyAdmin)

const listQuery = z.object({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().optional(),
  manager: z.string().trim().optional(),
  visibility: z.enum(["all", "visible", "hidden"]).default("all"),
  status: z.enum(["active", "archived", "all"]).default("active"),
  featured: z.enum(["true", "false"]).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc", "popular"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
})

const SORTS = {
  newest: { createdAt: -1 },
  price_asc: { pricePerPerson: 1, _id: 1 },
  price_desc: { pricePerPerson: -1, _id: 1 },
  popular: { bookingCount: -1, _id: 1 },
} as const

adminPackagesRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query)
  const match: Document = {}
  if (q.search) match.name = { $regex: escapeRegex(q.search), $options: "i" }
  if (q.category) match.categoryId = toObjectId(q.category, "category")
  if (q.manager) match.managerId = toObjectId(q.manager, "manager")
  if (q.visibility !== "all") match.isVisible = q.visibility === "visible"
  if (q.status !== "all") match.isArchived = q.status === "archived"
  if (q.featured) match.isFeatured = q.featured === "true"

  const packages = await collection("packages")
  const [result] = await packages
    .aggregate([
      { $match: match },
      {
        $facet: {
          items: [
            { $sort: SORTS[q.sort] },
            { $skip: (q.page - 1) * q.limit },
            { $limit: q.limit },
            ...withCategory,
            ...withManager,
            { $project: { ...cardProjection, managerId: 1, managerInactive: 1 } },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray()

  const total = result?.total[0]?.count ?? 0
  res.json({ packages: result?.items ?? [], total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) })
})

adminPackagesRouter.get("/:id", async (req, res) => {
  const packages = await collection("packages")
  const [item] = await packages
    .aggregate([{ $match: { _id: toObjectId(req.params.id, "package id") } }, ...withCategory, ...withManager])
    .toArray()
  if (!item) throw ApiError.notFound("Package not found.")
  res.json({ package: item })
})

// Admins can correct any field, e.g. a misleading description or a wrong category.
adminPackagesRouter.patch("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "package id")
  const data = parse(packageSchema.partial(), req.body)
  if (Object.keys(data).length === 0) throw ApiError.badRequest("Nothing to update.")

  const update: Document = { ...data, updatedAt: new Date() }
  if (data.categoryId) {
    const categories = await collection("categories")
    const categoryId = new ObjectId(data.categoryId)
    if (!(await categories.findOne({ _id: categoryId }))) throw ApiError.badRequest("Choose a valid category.")
    update.categoryId = categoryId
  }
  if (data.menuItems) update.menuItems = toMenuItems(data.menuItems)

  const packages = await collection("packages")
  const updated = await packages.findOneAndUpdate({ _id }, { $set: update }, { returnDocument: "after" })
  if (!updated) throw ApiError.notFound("Package not found.")
  res.json({ message: "Package updated.", package: updated })
})

adminPackagesRouter.patch("/:id/visibility", async (req, res) => {
  const { isVisible } = parse(z.object({ isVisible: z.boolean() }), req.body)
  const packages = await collection("packages")
  const updated = await packages.findOneAndUpdate(
    { _id: toObjectId(req.params.id, "package id"), isArchived: false },
    { $set: { isVisible, ...(isVisible ? {} : { isFeatured: false }), updatedAt: new Date() } },
    { returnDocument: "after", projection: { isVisible: 1, isFeatured: 1 } }
  )
  if (!updated) throw ApiError.notFound("Package not found.")
  res.json({ message: isVisible ? "Package is visible again." : "Package hidden from customers.", package: updated })
})

adminPackagesRouter.patch("/:id/featured", async (req, res) => {
  const { isFeatured } = parse(z.object({ isFeatured: z.boolean() }), req.body)
  const packages = await collection("packages")
  const filter = { _id: toObjectId(req.params.id, "package id"), isArchived: false }
  if (isFeatured && !(await packages.findOne({ ...filter, isVisible: true }))) {
    throw ApiError.badRequest("Only visible packages can be featured.")
  }
  const updated = await packages.findOneAndUpdate(
    filter,
    { $set: { isFeatured, updatedAt: new Date() } },
    { returnDocument: "after", projection: { isFeatured: 1 } }
  )
  if (!updated) throw ApiError.notFound("Package not found.")
  res.json({ message: isFeatured ? "Package featured on the home page." : "Package removed from featured.", package: updated })
})

adminPackagesRouter.delete("/:id", async (req, res) => {
  const result = await removePackage({ _id: toObjectId(req.params.id, "package id") })
  if (!result) throw ApiError.notFound("Package not found.")
  res.json({
    message: result.archived ? "Package removed. It stays in past booking records." : "Package deleted.",
    ...result,
  })
})
