import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { BOOKING_STATUSES } from "../types/booking.js"
import { customerBookingLink, notify } from "../services/notifications.js"

export const managerBookingsRouter = Router()
managerBookingsRouter.use(verifyToken, verifyManager)

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.")
  .transform((value) => new Date(`${value}T00:00:00.000Z`))

const listQuery = z.object({
  status: z.enum([...BOOKING_STATUSES, "Awaiting Payment"]).optional(),
  search: z.string().trim().max(80).optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  sort: z.enum(["newest", "event_date"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

const requestProjection = {
  customerName: 1,
  customerEmail: 1,
  contactPhone: 1,
  packageId: 1,
  "packageSnapshot.name": 1,
  "packageSnapshot.image": 1,
  "packageSnapshot.pricePerPerson": 1,
  eventType: 1,
  eventDate: 1,
  eventTime: 1,
  location: 1,
  guestCount: 1,
  specialRequests: 1,
  pricePerPerson: 1,
  totalAmount: 1,
  status: 1,
  paymentStatus: 1,
  createdAt: 1,
}

function mine(req: { user?: { id: string } }) {
  return new ObjectId(req.user!.id)
}

managerBookingsRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query)
  const match: Document = { managerId: mine(req) }
  if (q.status === "Awaiting Payment") Object.assign(match, { status: "Completed", paymentStatus: { $ne: "Paid" } })
  else if (q.status) match.status = q.status
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" }
    match.$or = [{ customerName: pattern }, { "packageSnapshot.name": pattern }, { location: pattern }]
  }
  if (q.from || q.to) {
    match.eventDate = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) }
  }

  const bookings = await collection("bookings")
  const [items, total] = await Promise.all([
    bookings
      .find(match)
      .sort(q.sort === "event_date" ? { eventDate: 1, _id: 1 } : { createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .project(requestProjection)
      .toArray(),
    bookings.countDocuments(match),
  ])
  res.json({ bookings: items, total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) })
})

// Per-status counts for the tabs on the requests page.
managerBookingsRouter.get("/counts", async (req, res) => {
  const bookings = await collection("bookings")
  const rows = await bookings
    .aggregate([
      { $match: { managerId: mine(req) } },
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

async function decide(
  req: { params: { id?: string }; user?: { id: string } },
  next: "Confirmed" | "Rejected",
  note: string
) {
  const _id = toObjectId(req.params.id, "booking id")
  const managerId = mine(req)
  const bookings = await collection("bookings")
  const existing = await bookings.findOne({ _id, managerId }, { projection: { status: 1, eventDate: 1 } })
  if (!existing) throw ApiError.notFound("Booking not found.")
  if (existing.status !== "Pending") {
    throw ApiError.conflict(`This request is already ${existing.status.toLowerCase()}.`)
  }

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  if (next === "Confirmed" && existing.eventDate < today) {
    throw ApiError.badRequest("The event date has passed. Reject this request instead.")
  }

  const now = new Date()
  const extra = next === "Confirmed" ? { confirmedAt: now } : { rejectedAt: now, rejectionReason: note }
  // Only the status changes. Price and total stay exactly as the server calculated them.
  const updated = await bookings.findOneAndUpdate(
    { _id, managerId, status: "Pending" },
    {
      $set: { status: next, ...extra, updatedAt: now },
      $push: { statusHistory: { status: next, at: now, by: managerId, note } } as Document,
    },
    { returnDocument: "after", projection: requestProjection }
  )
  if (!updated) throw ApiError.conflict("This request was just updated. Refresh and try again.")

  const owner = await bookings.findOne({ _id }, { projection: { customerId: 1 } })
  if (owner) {
    const packageName = updated.packageSnapshot?.name ?? "your package"
    await notify(owner.customerId, {
      type: "booking",
      title: next === "Confirmed" ? "Booking confirmed" : "Booking request declined",
      message:
        next === "Confirmed"
          ? `Your booking for ${packageName} is confirmed. No payment is needed until after the event.`
          : `Your request for ${packageName} was declined: ${note}`,
      link: customerBookingLink(_id),
    })
  }
  return updated
}

managerBookingsRouter.patch("/:id/accept", async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().max(300).optional() }), req.body ?? {})
  const booking = await decide(req, "Confirmed", note ?? "")
  res.json({ message: "Booking accepted. It is now confirmed.", booking })
})

managerBookingsRouter.patch("/:id/reject", async (req, res) => {
  const { reason } = parse(
    z.object({
      reason: z
        .string({ error: "Tell the customer why you are declining." })
        .trim()
        .min(5, "Tell the customer why you are declining.")
        .max(300, "Keep the reason under 300 characters."),
    }),
    req.body ?? {}
  )
  const booking = await decide(req, "Rejected", reason)
  res.json({ message: "Booking request declined.", booking })
})
