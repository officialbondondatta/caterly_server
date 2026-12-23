import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { parse } from "../utils/validate.js"
import type { BookingStatus } from "../types/booking.js"
import { bdt, customerBookingLink, notify } from "../services/notifications.js"

export const managerEventsRouter = Router()
managerEventsRouter.use(verifyToken, verifyManager)

// Events only move forward, one step at a time. "Paid" is not a status here:
// payment status changes only after the payment gateway is verified.
const NEXT_STATUS: Partial<Record<BookingStatus, BookingStatus>> = {
  Confirmed: "Preparation",
  Preparation: "In Progress",
  "In Progress": "Completed",
}

const VIEWS = {
  upcoming: { status: "Confirmed" },
  ongoing: { status: { $in: ["Preparation", "In Progress"] } },
  completed: { status: "Completed" },
  all: { status: { $in: ["Confirmed", "Preparation", "In Progress", "Completed"] } },
} as const

const eventProjection = {
  customerName: 1,
  customerEmail: 1,
  contactPhone: 1,
  "packageSnapshot.name": 1,
  "packageSnapshot.image": 1,
  eventType: 1,
  eventDate: 1,
  eventTime: 1,
  location: 1,
  guestCount: 1,
  specialRequests: 1,
  totalAmount: 1,
  status: 1,
  paymentStatus: 1,
  statusHistory: 1,
}

managerEventsRouter.get("/", async (req, res) => {
  const q = parse(
    z.object({
      view: z.enum(["upcoming", "ongoing", "completed", "all"]).default("all"),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(10),
    }),
    req.query
  )
  const match: Document = { managerId: new ObjectId(req.user!.id), ...VIEWS[q.view] }
  const bookings = await collection("bookings")
  const [items, total] = await Promise.all([
    bookings
      .find(match)
      // Upcoming work first; finished events newest first.
      .sort(q.view === "completed" ? { eventDate: -1 } : { eventDate: 1, eventTime: 1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .project(eventProjection)
      .toArray(),
    bookings.countDocuments(match),
  ])
  res.json({
    events: items.map((event) => ({ ...event, nextStatus: NEXT_STATUS[event.status as BookingStatus] ?? null })),
    total,
    page: q.page,
    limit: q.limit,
    totalPages: Math.ceil(total / q.limit),
  })
})

// Confirmed and in-progress events for one month, for the manager's calendar.
managerEventsRouter.get("/calendar", async (req, res) => {
  const { month } = parse(
    z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM.") }),
    req.query
  )
  const start = new Date(`${month}-01T00:00:00.000Z`)
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + 1)

  const bookings = await collection("bookings")
  const events = await bookings
    .find({
      managerId: new ObjectId(req.user!.id),
      status: { $in: ["Confirmed", "Preparation", "In Progress", "Completed"] },
      eventDate: { $gte: start, $lt: end },
    })
    .sort({ eventDate: 1, eventTime: 1 })
    .project({ customerName: 1, "packageSnapshot.name": 1, eventDate: 1, eventTime: 1, guestCount: 1, location: 1, status: 1 })
    .toArray()
  res.json({ month, events })
})

managerEventsRouter.patch("/:id/progress", async (req, res) => {
  const _id = toObjectId(req.params.id, "booking id")
  const managerId = new ObjectId(req.user!.id)
  const { status, note } = parse(
    z.object({
      status: z.enum(["Preparation", "In Progress", "Completed"], { error: "Choose the next event status." }),
      note: z.string().trim().max(300).optional(),
    }),
    req.body ?? {}
  )

  const bookings = await collection("bookings")
  const booking = await bookings.findOne({ _id, managerId }, { projection: { status: 1, eventDate: 1 } })
  if (!booking) throw ApiError.notFound("Event not found.")

  const expected = NEXT_STATUS[booking.status as BookingStatus]
  if (!expected) throw ApiError.conflict(`A ${booking.status.toLowerCase()} booking cannot be moved forward.`)
  if (status !== expected) {
    throw ApiError.badRequest(`This event is ${booking.status}. The next step is ${expected}.`)
  }

  if (status === "Completed") {
    const endOfToday = new Date()
    endOfToday.setUTCHours(23, 59, 59, 999)
    if (booking.eventDate > endOfToday) {
      throw ApiError.badRequest("You can mark the event completed on or after the event date.")
    }
  }

  const now = new Date()
  const timestampField = { Preparation: "preparationStartedAt", "In Progress": "startedAt", Completed: "completedAt" }[status]
  const timestamps = { [timestampField]: now }

  // Matching on the current status prevents two quick clicks from skipping a step.
  const updated = await bookings.findOneAndUpdate(
    { _id, managerId, status: booking.status },
    {
      $set: { status, ...timestamps, updatedAt: now },
      $push: { statusHistory: { status, at: now, by: managerId, note: note ?? "" } } as Document,
    },
    { returnDocument: "after", projection: eventProjection }
  )
  if (!updated) throw ApiError.conflict("This event was just updated. Refresh and try again.")

  const owner = await bookings.findOne({ _id }, { projection: { customerId: 1 } })
  if (owner) {
    const packageName = updated.packageSnapshot?.name ?? "your event"
    const messages: Record<string, { title: string; message: string }> = {
      Preparation: { title: "Your caterer is preparing", message: `Preparation has started for ${packageName}.` },
      "In Progress": { title: "Catering in progress", message: `Service for ${packageName} is under way.` },
      Completed: {
        title: "Event completed. Payment is due",
        message: `${packageName} is marked as completed. You can now pay ${bdt(updated.totalAmount)} from your booking page.`,
      },
    }
    await notify(owner.customerId, { type: "event", ...messages[status], link: customerBookingLink(_id) })
  }

  res.json({
    message:
      status === "Completed"
        ? "Event marked as completed. The customer can now pay."
        : `Event moved to ${status}.`,
    event: { ...updated, nextStatus: NEXT_STATUS[status] ?? null },
  })
})
