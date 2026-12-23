import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyCustomer, verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { parse } from "../utils/validate.js"
import { refreshPackageRating } from "../services/reviews.js"
import { notify } from "../services/notifications.js"

export const reviewsRouter = Router()

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

// Current name and photo come from the user record, so profile updates show on old reviews too.
const withAuthor: Document[] = [
  {
    $lookup: {
      from: "user",
      localField: "customerId",
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, image: 1 } }],
      as: "author",
    },
  },
  {
    $set: {
      customerName: { $ifNull: [{ $first: "$author.name" }, "$customerName"] },
      customerImage: { $first: "$author.image" },
    },
  },
  { $project: { author: 0, customerId: 0 } },
]

async function paged(match: Document, q: z.infer<typeof pageQuery>) {
  const reviews = await collection("reviews")
  const [result] = await reviews
    .aggregate([
      { $match: match },
      {
        $facet: {
          items: [{ $sort: { createdAt: -1 } }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, ...withAuthor],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray()
  const total = result?.total[0]?.count ?? 0
  return { reviews: result?.items ?? [], total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) }
}

// Home page testimonials: recent, well-rated reviews with a real comment.
reviewsRouter.get("/testimonials", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 6, 12)
  const reviews = await collection("reviews")
  const items = await reviews
    .aggregate([
      { $match: { isVisible: true, rating: { $gte: 4 } } },
      { $sort: { rating: -1, createdAt: -1 } },
      { $limit: limit },
      ...withAuthor,
      { $project: { bookingId: 0, managerId: 0, isVisible: 0 } },
    ])
    .toArray()
  res.json({ testimonials: items })
})

reviewsRouter.get("/package/:packageId", async (req, res) => {
  const packageId = toObjectId(req.params.packageId, "package id")
  const q = parse(pageQuery, req.query)
  const reviews = await collection("reviews")
  const [list, distribution] = await Promise.all([
    paged({ packageId, isVisible: true }, q),
    reviews
      .aggregate([{ $match: { packageId, isVisible: true } }, { $group: { _id: "$rating", count: { $sum: 1 } } }])
      .toArray(),
  ])
  const breakdown = Object.fromEntries([5, 4, 3, 2, 1].map((star) => [star, 0]))
  for (const row of distribution) breakdown[row._id] = row.count
  res.json({ ...list, breakdown })
})

const reviewSchema = z.object({
  bookingId: z.string({ error: "Choose a booking." }),
  rating: z.coerce
    .number({ error: "Choose a rating." })
    .int("Choose a rating from 1 to 5.")
    .min(1, "Choose a rating from 1 to 5.")
    .max(5, "Choose a rating from 1 to 5."),
  comment: z
    .string({ error: "Write a short review." })
    .trim()
    .min(10, "Write at least 10 characters.")
    .max(600, "Keep the review under 600 characters."),
})

reviewsRouter.post("/", verifyToken, verifyCustomer, async (req, res) => {
  const data = parse(reviewSchema, req.body)
  const bookingId = toObjectId(data.bookingId, "booking id")
  const customerId = new ObjectId(req.user!.id)

  const bookings = await collection("bookings")
  const booking = await bookings.findOne({ _id: bookingId, customerId })
  if (!booking) throw ApiError.notFound("Booking not found.")
  if (booking.status !== "Completed" || booking.paymentStatus !== "Paid") {
    throw ApiError.badRequest("You can review a booking after the event is completed and paid.")
  }

  const reviews = await collection("reviews")
  const review = {
    bookingId,
    packageId: booking.packageId,
    managerId: booking.managerId,
    customerId,
    customerName: req.user!.name,
    packageName: booking.packageSnapshot.name,
    businessName: booking.packageSnapshot.businessName,
    eventType: booking.eventType,
    rating: data.rating,
    comment: data.comment,
    isVisible: true,
    createdAt: new Date(),
  }
  try {
    const { insertedId } = await reviews.insertOne(review)
    await refreshPackageRating(booking.packageId)
    await notify(booking.managerId, {
      type: "booking",
      title: `New ${data.rating}-star review`,
      message: `${req.user!.name} reviewed ${booking.packageSnapshot.name}.`,
      link: "/dashboard/manager",
    })
    res.status(201).json({ message: "Thanks for your review.", review: { _id: insertedId, ...review } })
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw ApiError.conflict("You have already reviewed this booking.")
    throw error
  }
})

reviewsRouter.get("/my", verifyToken, verifyCustomer, async (req, res) => {
  res.json(await paged({ customerId: new ObjectId(req.user!.id) }, parse(pageQuery, req.query)))
})

reviewsRouter.get("/manager", verifyToken, verifyManager, async (req, res) => {
  const managerId = new ObjectId(req.user!.id)
  const reviews = await collection("reviews")
  const [list, [stats]] = await Promise.all([
    paged({ managerId, isVisible: true }, parse(pageQuery, req.query)),
    reviews
      .aggregate([
        { $match: { managerId, isVisible: true } },
        { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ])
  res.json({ ...list, average: stats ? Math.round(stats.average * 10) / 10 : 0, count: stats?.count ?? 0 })
})

reviewsRouter.get("/admin", verifyToken, verifyAdmin, async (req, res) => {
  const q = parse(pageQuery.extend({ visibility: z.enum(["all", "visible", "hidden"]).default("all") }), req.query)
  const match: Document = q.visibility === "all" ? {} : { isVisible: q.visibility === "visible" }
  res.json(await paged(match, q))
})

// Admins hide abusive or fake reviews; the package rating is recalculated without them.
reviewsRouter.patch("/:id/visibility", verifyToken, verifyAdmin, async (req, res) => {
  const { isVisible } = parse(z.object({ isVisible: z.boolean() }), req.body)
  const reviews = await collection("reviews")
  const updated = await reviews.findOneAndUpdate(
    { _id: toObjectId(req.params.id, "review id") },
    { $set: { isVisible } },
    { returnDocument: "after", projection: { packageId: 1, isVisible: 1 } }
  )
  if (!updated) throw ApiError.notFound("Review not found.")
  await refreshPackageRating(updated.packageId)
  res.json({ message: isVisible ? "Review is visible again." : "Review hidden.", review: updated })
})
