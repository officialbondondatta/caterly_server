import { Router } from "express"
import { type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { cardProjection, withCategory } from "../services/packages.js"
import { notify } from "../services/notifications.js"

export const adminManagersRouter = Router()
adminManagersRouter.use(verifyToken, verifyAdmin)

const MANAGER = "Catering Manager"

const publicUserFields = {
  name: 1,
  email: 1,
  image: 1,
  phone: 1,
  role: 1,
  isActive: 1,
  businessName: 1,
  businessDescription: 1,
  businessPhone: 1,
  businessAddress: 1,
  businessImage: 1,
  createdAt: 1,
}

const withManagerStats: Document[] = [
  {
    $lookup: {
      from: "packages",
      let: { id: "$_id" },
      pipeline: [{ $match: { $expr: { $eq: ["$managerId", "$$id"] }, isArchived: false } }, { $count: "count" }],
      as: "packageStats",
    },
  },
  {
    $lookup: {
      from: "bookings",
      let: { id: "$_id" },
      pipeline: [
        { $match: { $expr: { $eq: ["$managerId", "$$id"] } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
            revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$totalAmount", 0] } },
          },
        },
      ],
      as: "bookingStats",
    },
  },
  {
    $set: {
      packageCount: { $ifNull: [{ $first: "$packageStats.count" }, 0] },
      bookingCount: { $ifNull: [{ $first: "$bookingStats.total" }, 0] },
      completedEvents: { $ifNull: [{ $first: "$bookingStats.completed" }, 0] },
      revenue: { $ifNull: [{ $first: "$bookingStats.revenue" }, 0] },
    },
  },
  { $project: { packageStats: 0, bookingStats: 0 } },
]

adminManagersRouter.get("/", async (req, res) => {
  const q = parse(
    z.object({
      search: z.string().trim().max(80).optional(),
      status: z.enum(["all", "active", "inactive"]).default("all"),
    }),
    req.query
  )
  const match: Document = { role: MANAGER }
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" }
    match.$or = [{ name: pattern }, { email: pattern }, { businessName: pattern }]
  }
  if (q.status === "active") match.isActive = { $ne: false }
  if (q.status === "inactive") match.isActive = false

  const users = await collection("user")
  const managers = await users
    .aggregate([{ $match: match }, { $sort: { createdAt: -1 } }, { $project: publicUserFields }, ...withManagerStats])
    .toArray()
  res.json({ managers })
})

// Promotes an existing account. People can't sign up as managers themselves.
adminManagersRouter.post("/", async (req, res) => {
  const { email } = parse(
    z.object({ email: z.email({ error: "Enter a valid email address." }).trim().toLowerCase() }),
    req.body
  )
  const users = await collection("user")
  const user = await users.findOne({ email })
  if (!user) throw ApiError.notFound("No account uses this email. Ask the caterer to register first.")
  if (user.role === MANAGER) throw ApiError.conflict("This account is already a catering manager.")
  if (user.role === "Admin") throw ApiError.badRequest("Admins cannot be turned into managers here.")

  await users.updateOne({ _id: user._id }, { $set: { role: MANAGER, isActive: true, updatedAt: new Date() } })
  await notify(user._id, {
    type: "account",
    title: "You're now a catering manager",
    message: "Your account can now create packages and receive bookings. Log out and back in to open the manager dashboard.",
    link: "/dashboard/manager",
  })
  res.status(201).json({ message: `${user.name} is now a catering manager.` })
})

adminManagersRouter.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "manager id")
  const users = await collection("user")
  const [manager] = await users
    .aggregate([{ $match: { _id, role: MANAGER } }, { $project: publicUserFields }, ...withManagerStats])
    .toArray()
  if (!manager) throw ApiError.notFound("Manager not found.")

  const packages = await (await collection("packages"))
    .aggregate([
      { $match: { managerId: _id } },
      { $sort: { createdAt: -1 } },
      ...withCategory,
      { $project: { ...cardProjection, businessName: "$$REMOVE" } },
    ])
    .toArray()
  const bookings = await (await collection("bookings"))
    .find({ managerId: _id })
    .sort({ createdAt: -1 })
    .limit(20)
    .project({ packageSnapshot: { name: 1 }, customerName: 1, eventDate: 1, guestCount: 1, totalAmount: 1, status: 1, paymentStatus: 1, createdAt: 1 })
    .toArray()

  res.json({ manager, packages, bookings })
})

adminManagersRouter.patch("/:id/status", async (req, res) => {
  const _id = toObjectId(req.params.id, "manager id")
  const { isActive } = parse(z.object({ isActive: z.boolean() }), req.body)
  const users = await collection("user")
  const result = await users.updateOne({ _id, role: MANAGER }, { $set: { isActive, updatedAt: new Date() } })
  if (!result.matchedCount) throw ApiError.notFound("Manager not found.")

  const packages = await collection("packages")
  await packages.updateMany({ managerId: _id }, { $set: { managerInactive: !isActive, updatedAt: new Date() } })
  if (!isActive) {
    // Ends their sessions; their API tokens also stop working because verifyToken checks isActive.
    await (await collection("session")).deleteMany({ userId: _id })
  }

  res.json({
    message: isActive
      ? "Manager reactivated. Their packages are listed again."
      : "Manager deactivated. Their packages are hidden and they have been logged out.",
  })
})
