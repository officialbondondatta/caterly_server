import { Router } from "express"
import { ObjectId } from "mongodb"
import { collection } from "../config/db.js"
import { verifyCustomer, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"
import { bookingQuoteSchema, bookingSchema } from "../validators/booking.js"
import { priceBooking } from "../services/bookings.js"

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

  res.status(201).json({
    message: "Booking request sent. The caterer will confirm or decline it soon.",
    booking: { _id: insertedId, ...booking },
  })
})
