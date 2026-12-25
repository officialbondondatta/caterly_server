import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { bdt, customerBookingLink, notify } from "../services/notifications.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { BOOKING_STATUSES, PAYMENT_STATUSES } from "../types/booking.js"

export const adminBookingsRouter = Router()
adminBookingsRouter.use(verifyToken, verifyAdmin)

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.")
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((date) => !Number.isNaN(date.getTime()), "Use a valid date.")

const listQuery = z.object({
  status: z.enum([...BOOKING_STATUSES, "Awaiting Payment"]).optional(),
  search: z.string().trim().max(80).optional(),
  manager: z.string().trim().optional(),
  payment: z.enum(PAYMENT_STATUSES).optional(),
  from: day.optional(),
  to: day.optional(),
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
  customerId: 1,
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
  cancelledBy: 1,
  createdAt: 1,
}

adminBookingsRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query)
  const match: Document = {}
  if (q.status === "Awaiting Payment") Object.assign(match, { status: "Completed", paymentStatus: { $ne: "Paid" } })
  else if (q.status) match.status = q.status
  if (q.manager) match.managerId = toObjectId(q.manager, "manager")
  if (q.payment) match.paymentStatus = q.payment
  if (q.from && q.to && q.from > q.to) throw ApiError.badRequest("The start date must be before the end date.")
  if (q.from || q.to) match.eventDate = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) }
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

// Caterers that have at least one booking, for the caterer filter.
adminBookingsRouter.get("/managers", async (_req, res) => {
  const bookings = await collection("bookings")
  const managers = await bookings
    .aggregate([
      { $group: { _id: "$managerId", businessName: { $last: "$packageSnapshot.businessName" }, bookings: { $sum: 1 } } },
      { $sort: { businessName: 1 } },
    ])
    .toArray()
  res.json({ managers })
})

// For reported or fraudulent bookings. A paid booking can't be cancelled here: that needs a refund first.
const CANCELLABLE = ["Pending", "Confirmed", "Preparation", "In Progress", "Completed"]

adminBookingsRouter.patch("/:id/cancel", async (req, res) => {
  const _id = toObjectId(req.params.id, "booking id")
  const { reason } = parse(
    z.object({
      reason: z
        .string({ error: "Give a reason for cancelling." })
        .trim()
        .min(10, "Give a reason of at least 10 characters.")
        .max(300, "Keep the reason under 300 characters."),
    }),
    req.body ?? {}
  )

  const bookings = await collection("bookings")
  const now = new Date()
  const adminId = new ObjectId(req.user!.id)
  // Status and payment checks are part of the update, so a payment that lands at the same moment wins.
  const updated = await bookings.findOneAndUpdate(
    { _id, status: { $in: CANCELLABLE }, paymentStatus: { $nin: ["Paid", "Pending"] } },
    {
      $set: { status: "Cancelled", cancelledAt: now, cancelReason: reason, cancelledBy: "Admin", updatedAt: now },
      $push: { statusHistory: { status: "Cancelled", at: now, by: adminId, note: reason } } as Document,
    },
    { returnDocument: "after", projection }
  )

  if (!updated) {
    const existing = await bookings.findOne({ _id }, { projection: { status: 1, paymentStatus: 1 } })
    if (!existing) throw ApiError.notFound("Booking not found.")
    if (existing.status === "Cancelled") throw ApiError.conflict("This booking is already cancelled.")
    if (existing.status === "Rejected") throw ApiError.conflict("This booking was declined by the caterer.")
    throw ApiError.conflict(
      existing.paymentStatus === "Paid"
        ? "This booking is paid. Refund the payment in Stripe before cancelling it."
        : "A payment for this booking is being processed. Try again in a few minutes."
    )
  }

  const name = updated.packageSnapshot.name
  await Promise.all([
    notify(updated.customerId, {
      type: "booking",
      title: "Booking cancelled by Caterly",
      message: `Your booking for ${name} was cancelled. Reason: ${reason}`,
      link: customerBookingLink(_id),
    }),
    notify(updated.managerId, {
      type: "booking",
      title: "Booking cancelled by Caterly",
      message: `The booking from ${updated.customerName} for ${name} (${bdt(updated.totalAmount)}) was cancelled. Reason: ${reason}`,
      link: "/dashboard/manager/bookings",
    }),
  ])
  res.json({ message: "Booking cancelled.", booking: updated })
})
