import { Router } from "express"
import { type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { ROLES } from "../types/auth.js"
import { notify } from "../services/notifications.js"
import { ACTIVE_BOOKING_STATUSES, MANAGER, publicUserFields, setUserActive } from "../services/users.js"

export const adminUsersRouter = Router()
adminUsersRouter.use(verifyToken, verifyAdmin)

const withCustomerStats: Document[] = [
  {
    $lookup: {
      from: "bookings",
      let: { id: "$_id" },
      pipeline: [
        { $match: { $expr: { $eq: ["$customerId", "$$id"] } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            spent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$totalAmount", 0] } },
            lastBookingAt: { $max: "$createdAt" },
          },
        },
      ],
      as: "stats",
    },
  },
  {
    $set: {
      bookingCount: { $ifNull: [{ $first: "$stats.total" }, 0] },
      totalSpent: { $ifNull: [{ $first: "$stats.spent" }, 0] },
      lastBookingAt: { $first: "$stats.lastBookingAt" },
    },
  },
  { $project: { stats: 0 } },
]

adminUsersRouter.get("/", async (req, res) => {
  const q = parse(
    z.object({
      role: z.enum([...ROLES, "all"]).default("Customer"),
      search: z.string().trim().max(80).optional(),
      status: z.enum(["all", "active", "inactive"]).default("all"),
      sort: z.enum(["newest", "oldest", "name"]).default("newest"),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(12),
    }),
    req.query
  )
  const match: Document = q.role === "all" ? {} : { role: q.role }
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" }
    match.$or = [{ name: pattern }, { email: pattern }, { phone: pattern }]
  }
  if (q.status === "active") match.isActive = { $ne: false }
  if (q.status === "inactive") match.isActive = false
  const sort: Document = q.sort === "name" ? { name: 1 } : { createdAt: q.sort === "oldest" ? 1 : -1 }

  const users = await collection("user")
  const [result] = await users
    .aggregate([
      { $match: match },
      {
        $facet: {
          items: [
            { $sort: sort },
            { $skip: (q.page - 1) * q.limit },
            { $limit: q.limit },
            { $project: publicUserFields },
            ...withCustomerStats,
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray()
  const total = result?.total[0]?.count ?? 0
  res.json({ users: result?.items ?? [], total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) })
})

adminUsersRouter.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "user id")
  const users = await collection("user")
  const [user] = await users.aggregate([{ $match: { _id } }, { $project: publicUserFields }, ...withCustomerStats]).toArray()
  if (!user) throw ApiError.notFound("User not found.")

  const bookings = await (await collection("bookings"))
    .find({ customerId: _id })
    .sort({ createdAt: -1 })
    .limit(20)
    .project({ packageSnapshot: { name: 1, businessName: 1 }, eventType: 1, eventDate: 1, guestCount: 1, totalAmount: 1, status: 1, paymentStatus: 1, createdAt: 1 })
    .toArray()
  res.json({ user, bookings })
})

const roleMessages: Record<string, { title: string; message: string; link: string }> = {
  Customer: { title: "Your role changed", message: "Your account is now a customer account.", link: "/dashboard/customer" },
  [MANAGER]: {
    title: "You're now a catering manager",
    message: "Your account can now create packages and receive bookings. Log out and back in to open the manager dashboard.",
    link: "/dashboard/manager",
  },
  Admin: { title: "You're now an admin", message: "Your account can now manage Caterly.", link: "/dashboard/admin" },
}

adminUsersRouter.patch("/:id/role", async (req, res) => {
  const _id = toObjectId(req.params.id, "user id")
  const { role } = parse(z.object({ role: z.enum(ROLES, { error: "Choose a valid role." }) }), req.body)
  if (_id.toHexString() === req.user!.id) throw ApiError.badRequest("You cannot change your own role.")

  const users = await collection("user")
  const user = await users.findOne({ _id }, { projection: { name: 1, role: 1 } })
  if (!user) throw ApiError.notFound("User not found.")
  if (user.role === role) throw ApiError.conflict(`${user.name} is already ${role === "Admin" ? "an admin" : `a ${role.toLowerCase()}`}.`)

  // Open work would be stranded if the role changed underneath it.
  const bookings = await collection("bookings")
  const owner = user.role === MANAGER ? { managerId: _id } : { customerId: _id }
  const open = await bookings.countDocuments({
    ...owner,
    $or: [{ status: { $in: ACTIVE_BOOKING_STATUSES } }, { status: "Completed", paymentStatus: { $ne: "Paid" } }],
  })
  if (open) {
    throw ApiError.conflict(
      `${user.name} has ${open} open booking${open > 1 ? "s" : ""}. They need to be finished or cancelled before the role can change.`
    )
  }

  await users.updateOne({ _id }, { $set: { role, isActive: true, updatedAt: new Date() } })
  const packages = await collection("packages")
  if (user.role === MANAGER || role === MANAGER) {
    await packages.updateMany({ managerId: _id }, { $set: { managerInactive: role !== MANAGER, updatedAt: new Date() } })
  }
  await notify(_id, { type: "account", ...roleMessages[role]! })
  res.json({ message: `${user.name} is now ${role === "Admin" ? "an admin" : `a ${role.toLowerCase()}`}.` })
})

adminUsersRouter.patch("/:id/status", async (req, res) => {
  const _id = toObjectId(req.params.id, "user id")
  const { isActive } = parse(z.object({ isActive: z.boolean() }), req.body)
  if (_id.toHexString() === req.user!.id) throw ApiError.badRequest("You cannot deactivate your own account.")

  const users = await collection("user")
  const user = await users.findOne({ _id }, { projection: { name: 1 } })
  if (!user) throw ApiError.notFound("User not found.")
  await setUserActive(_id, isActive)
  res.json({ message: isActive ? `${user.name} can log in again.` : `${user.name} is deactivated and has been logged out.` })
})
