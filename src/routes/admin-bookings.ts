import { Router } from "express"
import { type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { BOOKING_STATUSES } from "../types/booking.js"

export const adminBookingsRouter = Router()
adminBookingsRouter.use(verifyToken, verifyAdmin)

const listQuery = z.object({
  status: z.enum([...BOOKING_STATUSES, "Awaiting Payment"]).optional(),
  search: z.string().trim().max(80).optional(),
  manager: z.string().trim().optional(),
  sort: z.enum(["newest", "event_date", "amount"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

const SORTS = {
  newest: { createdAt: -1 },
  event_date: { eventDate: 1, _id: 1 },
  amount: { totalAmount: -1, _id: 1 },
} as const

const projection = {
  customerName: 1,
  customerEmail: 1,
  contactPhone: 1,
  managerId: 1,
  packageId: 1,
  "packageSnapshot.name": 1,
  "packageSnapshot.image": 1,
  "packageSnapshot.businessName": 1,
  eventType: 1,
  eventDate: 1,
  eventTime: 1,
  location: 1,
  guestCount: 1,
  pricePerPerson: 1,
  totalAmount: 1,
  status: 1,
  paymentStatus: 1,
  rejectionReason: 1,
  cancelReason: 1,
  createdAt: 1,
}

adminBookingsRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query)
  const match: Document = {}
  if (q.status === "Awaiting Payment") Object.assign(match, { status: "Completed", paymentStatus: { $ne: "Paid" } })
  else if (q.status) match.status = q.status
  if (q.manager) match.managerId = toObjectId(q.manager, "manager")
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" }
    match.$or = [
      { customerName: pattern },
      { customerEmail: pattern },
      { "packageSnapshot.name": pattern },
      { "packageSnapshot.businessName": pattern },
      { location: pattern },
    ]
  }

  const bookings = await collection("bookings")
  const [items, total] = await Promise.all([
    bookings
      .find(match)
      .sort(SORTS[q.sort])
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .project(projection)
      .toArray(),
    bookings.countDocuments(match),
  ])
  res.json({ bookings: items, total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) })
})

// Per-status counts for the tabs on the admin bookings page.
adminBookingsRouter.get("/counts", async (_req, res) => {
  const bookings = await collection("bookings")
  const rows = await bookings
    .aggregate([
      {
        $group: {
          _id: null,
          all: { $sum: 1 },
          ...Object.fromEntries(
            BOOKING_STATUSES.map((status) => [status, { $sum: { $cond: [{ $eq: ["$status", status] }, 1, 0] } }])
          ),
          "Awaiting Payment": {
            $sum: {
              $cond: [{ $and: [{ $eq: ["$status", "Completed"] }, { $ne: ["$paymentStatus", "Paid"] }] }, 1, 0],
            },
          },
        },
      },
      { $project: { _id: 0 } },
    ])
    .toArray()
  res.json({ counts: rows[0] ?? { all: 0 } })
})
