import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyCustomer, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"
import { toObjectId } from "../utils/object-id.js"
import { BOOKING_STATUSES } from "../types/booking.js"
import { bookingQuoteSchema, bookingSchema } from "../validators/booking.js"
import { priceBooking } from "../services/bookings.js"
import { bdt, customerBookingLink, notify } from "../services/notifications.js"

export const bookingsRouter = Router()
bookingsRouter.use(verifyToken)

// Lets the booking form show the exact total the server will charge, without saving anything.
bookingsRouter.post("/quote", async (req, res) => {
  const { packageId, guestCount } = parse(bookingQuoteSchema, req.body)
  const { pricePerPerson, totalAmount, pkg } = await priceBooking(packageId, guestCount)
  res.json({ pricePerPerson, guestCount, totalAmount, minGuests: pkg.minGuests })
})

bookingsRouter.post("/", verifyCustomer, async (req, res) => {
  const data = parse(bookingSchema, req.body)
  const { pkg, pricePerPerson, totalAmount } = await priceBooking(data.packageId, data.guestCount)
  const customerId = new ObjectId(req.user!.id)

  const bookings = await collection("bookings")
  const duplicate = await bookings.findOne({
    customerId,
    packageId: pkg._id,
    eventDate: data.eventDate,
    status: { $in: ["Pending", "Confirmed", "Preparation", "In Progress"] },
  })
  if (duplicate) {
    throw ApiError.conflict("You already have an active booking for this package on that date.")
  }

  const [category, manager] = await Promise.all([
    (await collection("categories")).findOne({ _id: pkg.categoryId }, { projection: { name: 1 } }),
    (await collection("user")).findOne({ _id: pkg.managerId }, { projection: { name: 1, businessName: 1 } }),
  ])

  const now = new Date()
  const booking = {
    customerId,
    customerName: req.user!.name,
    customerEmail: req.user!.email,
    contactPhone: data.contactPhone,
    managerId: pkg.managerId,
    packageId: pkg._id,
    packageSnapshot: {
      name: pkg.name,
      image: pkg.image,
      categoryName: category?.name ?? "",
      businessName: manager?.businessName ?? manager?.name ?? "",
      pricePerPerson,
      minGuests: pkg.minGuests,
      menuItems: pkg.menuItems,
    },
    eventType: data.eventType,
    eventDate: data.eventDate,
    eventTime: data.eventTime,
    location: data.location,
    guestCount: data.guestCount,
    specialRequests: data.specialRequests,
    pricePerPerson,
    totalAmount,
    status: "Pending",
    paymentStatus: "Unpaid",
    statusHistory: [{ status: "Pending", at: now, by: customerId }],
    createdAt: now,
    updatedAt: now,
  }

  const { insertedId } = await bookings.insertOne(booking)
  await (await collection("packages")).updateOne({ _id: pkg._id }, { $inc: { bookingCount: 1 } })
  await notify(pkg.managerId, {
    type: "booking",
    title: "New booking request",
    message: `${req.user!.name} requested ${pkg.name} for ${data.guestCount} guests (${bdt(totalAmount)}).`,
    link: "/dashboard/manager/bookings",
  })
  await notify(customerId, {
    type: "booking",
    title: "Booking request sent",
    message: `Your quote for ${pkg.name}: ${data.guestCount} guests × ${bdt(pricePerPerson)} = ${bdt(totalAmount)}. We'll let you know when the caterer responds.`,
    link: customerBookingLink(insertedId),
  })

  res.status(201).json({
    message: "Booking request sent. The caterer will confirm or decline it soon.",
    booking: { _id: insertedId, ...booking },
  })
})

const summaryProjection = {
  packageId: 1,
  "packageSnapshot.name": 1,
  "packageSnapshot.image": 1,
  "packageSnapshot.businessName": 1,
  "packageSnapshot.categoryName": 1,
  eventType: 1,
  eventDate: 1,
  eventTime: 1,
  location: 1,
  guestCount: 1,
  pricePerPerson: 1,
  totalAmount: 1,
  status: 1,
  paymentStatus: 1,
  createdAt: 1,
  updatedAt: 1,
}

bookingsRouter.get("/my", verifyCustomer, async (req, res) => {
  const q = parse(
    z.object({
      status: z.enum([...BOOKING_STATUSES, "Awaiting Payment"]).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(10),
    }),
    req.query
  )
  const match: Document = { customerId: new ObjectId(req.user!.id) }
  if (q.status === "Awaiting Payment") Object.assign(match, { status: "Completed", paymentStatus: { $ne: "Paid" } })
  else if (q.status) match.status = q.status

  const bookings = await collection("bookings")
  const [items, total] = await Promise.all([
    bookings
      .find(match)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .project(summaryProjection)
      .toArray(),
    bookings.countDocuments(match),
  ])
  res.json({ bookings: items, total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) })
})

// Visible to the customer who made it, the caterer it was sent to, and admins.
bookingsRouter.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "booking id")
  const userId = new ObjectId(req.user!.id)
  const access: Document =
    req.user!.role === "Admin"
      ? {}
      : req.user!.role === "Catering Manager"
        ? { managerId: userId }
        : { customerId: userId }

  const bookings = await collection("bookings")
  const [booking] = await bookings
    .aggregate([
      { $match: { _id, ...access } },
      {
        $lookup: {
          from: "user",
          localField: "managerId",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, businessName: 1, businessPhone: 1, businessAddress: 1, businessImage: 1 } }],
          as: "manager",
        },
      },
      { $set: { manager: { $first: "$manager" } } },
      {
        $lookup: {
          from: "payments",
          localField: "_id",
          foreignField: "bookingId",
          pipeline: [
            { $sort: { createdAt: -1 } },
            { $project: { transactionId: 1, amount: 1, currency: 1, method: 1, status: 1, paidAt: 1, createdAt: 1 } },
          ],
          as: "payments",
        },
      },
      {
        $lookup: {
          from: "reviews",
          localField: "_id",
          foreignField: "bookingId",
          pipeline: [{ $project: { rating: 1, comment: 1, createdAt: 1 } }],
          as: "review",
        },
      },
      { $set: { review: { $first: "$review" } } },
    ])
    .toArray()

  // Same response whether it doesn't exist or belongs to someone else, so ids can't be probed.
  if (!booking) throw ApiError.notFound("Booking not found.")
  res.json({ booking })
})

bookingsRouter.patch("/:id/cancel", verifyCustomer, async (req, res) => {
  const _id = toObjectId(req.params.id, "booking id")
  const customerId = new ObjectId(req.user!.id)
  const { reason } = parse(
    z.object({ reason: z.string().trim().max(300, "Keep the reason under 300 characters.").optional() }),
    req.body ?? {}
  )

  const bookings = await collection("bookings")
  const now = new Date()
  // The status check is part of the update, so a booking the caterer just accepted can't be cancelled.
  const updated = await bookings.findOneAndUpdate(
    { _id, customerId, status: "Pending" },
    {
      $set: { status: "Cancelled", cancelledAt: now, cancelReason: reason ?? "", updatedAt: now },
      $push: { statusHistory: { status: "Cancelled", at: now, by: customerId, note: reason ?? "" } } as Document,
    },
    { returnDocument: "after", projection: summaryProjection }
  )

  if (!updated) {
    const existing = await bookings.findOne({ _id, customerId }, { projection: { status: 1 } })
    if (!existing) throw ApiError.notFound("Booking not found.")
    if (existing.status === "Cancelled") throw ApiError.conflict("This booking is already cancelled.")
    throw ApiError.conflict(
      `This booking is ${existing.status.toLowerCase()} and can no longer be cancelled here. Contact the caterer.`
    )
  }
  const full = await bookings.findOne({ _id }, { projection: { managerId: 1, customerName: 1, "packageSnapshot.name": 1 } })
  if (full) {
    await notify(full.managerId, {
      type: "booking",
      title: "Booking request cancelled",
      message: `${full.customerName} cancelled their request for ${full.packageSnapshot.name}.`,
      link: "/dashboard/manager/bookings",
    })
  }
  res.json({ message: "Booking cancelled.", booking: updated })
})
