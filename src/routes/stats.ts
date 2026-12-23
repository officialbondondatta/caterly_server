import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyCustomer, verifyManager, verifyToken } from "../middleware/auth.js"
import { parse } from "../utils/validate.js"
import { BOOKING_STATUSES, EVENT_TYPES } from "../types/booking.js"
import { countsBy, fillMonths, monthKey, monthsBack, round1, startOfToday } from "../services/stats.js"

export const statsRouter = Router()
statsRouter.use(verifyToken)

const monthsQuery = z.object({
  months: z.coerce
    .number()
    .int("Choose between 3 and 12 months.")
    .min(3, "Choose between 3 and 12 months.")
    .max(12, "Choose between 3 and 12 months.")
    .default(6),
})

const upcomingCard = {
  packageSnapshot: { name: 1, image: 1, businessName: 1 },
  customerName: 1,
  eventType: 1,
  eventDate: 1,
  eventTime: 1,
  location: 1,
  guestCount: 1,
  totalAmount: 1,
  status: 1,
}

const awaitingPayment = { status: "Completed", paymentStatus: { $ne: "Paid" } }
const upcomingStatuses = ["Pending", "Confirmed", "Preparation", "In Progress"]

statsRouter.get("/customer", verifyCustomer, async (req, res) => {
  const customerId = new ObjectId(req.user!.id)
  const { months } = parse(monthsQuery, req.query)
  const bookings = await collection("bookings")

  const [result] = await bookings
    .aggregate([
      { $match: { customerId } },
      {
        $facet: {
          byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
          spent: [
            { $match: { paymentStatus: "Paid" } },
            { $group: { _id: null, total: { $sum: "$paidAmount" }, count: { $sum: 1 }, guests: { $sum: "$guestCount" } } },
          ],
          awaiting: [
            { $match: awaitingPayment },
            { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$totalAmount" } } },
          ],
          monthly: [
            { $match: { paymentStatus: "Paid", paidAt: { $gte: monthsBack(months) } } },
            { $group: { _id: monthKey("$paidAt"), spent: { $sum: "$paidAmount" }, events: { $sum: 1 } } },
          ],
          byEventType: [
            { $match: { status: { $nin: ["Rejected", "Cancelled"] } } },
            { $group: { _id: "$eventType", count: { $sum: 1 } } },
          ],
          upcoming: [
            { $match: { status: { $in: upcomingStatuses }, eventDate: { $gte: startOfToday() } } },
            { $sort: { eventDate: 1 } },
            { $limit: 5 },
            { $project: upcomingCard },
          ],
          toReview: [
            { $match: { status: "Completed", paymentStatus: "Paid" } },
            { $lookup: { from: "reviews", localField: "_id", foreignField: "bookingId", as: "review" } },
            { $match: { review: { $size: 0 } } },
            { $sort: { eventDate: -1 } },
            { $project: { packageSnapshot: { name: 1, image: 1 }, eventDate: 1 } },
          ],
        },
      },
    ])
    .toArray()

  const r = result!
  const byStatus = countsBy(r.byStatus, BOOKING_STATUSES)
  res.json({
    totals: {
      bookings: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      upcoming: byStatus.Pending! + byStatus.Confirmed! + byStatus.Preparation! + byStatus["In Progress"]!,
      completed: byStatus.Completed!,
      spent: r.spent[0]?.total ?? 0,
      paidEvents: r.spent[0]?.count ?? 0,
      guestsServed: r.spent[0]?.guests ?? 0,
    },
    awaitingPayment: { count: r.awaiting[0]?.count ?? 0, amount: r.awaiting[0]?.amount ?? 0 },
    byStatus,
    byEventType: countsBy(r.byEventType, EVENT_TYPES),
    monthlySpending: fillMonths(r.monthly, months, { spent: 0, events: 0 }),
    upcoming: r.upcoming,
    toReview: r.toReview,
  })
})

statsRouter.get("/manager", verifyManager, async (req, res) => {
  const managerId = new ObjectId(req.user!.id)
  const { months } = parse(monthsQuery, req.query)
  const today = startOfToday()
  const bookings = await collection("bookings")

  const [[result], [packageStats], [ratingStats]] = await Promise.all([
    bookings
      .aggregate([
        { $match: { managerId } },
        {
          $facet: {
            byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            revenue: [
              { $match: { paymentStatus: "Paid" } },
              { $group: { _id: null, total: { $sum: "$paidAmount" }, count: { $sum: 1 }, guests: { $sum: "$guestCount" } } },
            ],
            awaiting: [
              { $match: awaitingPayment },
              { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$totalAmount" } } },
            ],
            upcomingCount: [
              { $match: { status: { $in: ["Confirmed", "Preparation"] }, eventDate: { $gte: today } } },
              { $count: "count" },
            ],
            monthly: [
              { $match: { paymentStatus: "Paid", paidAt: { $gte: monthsBack(months) } } },
              { $group: { _id: monthKey("$paidAt"), revenue: { $sum: "$paidAmount" }, events: { $sum: 1 } } },
            ],
            monthlyRequests: [
              { $match: { createdAt: { $gte: monthsBack(months) } } },
              {
                $group: {
                  _id: monthKey("$createdAt"),
                  requests: { $sum: 1 },
                  accepted: { $sum: { $cond: [{ $in: ["$status", ["Rejected", "Cancelled", "Pending"]] }, 0, 1] } },
                },
              },
            ],
            byEventType: [
              { $match: { status: { $nin: ["Rejected", "Cancelled"] } } },
              { $group: { _id: "$eventType", count: { $sum: 1 } } },
            ],
            topPackages: [
              { $match: { status: { $nin: ["Rejected", "Cancelled"] } } },
              {
                $group: {
                  _id: "$packageId",
                  name: { $last: "$packageSnapshot.name" },
                  bookings: { $sum: 1 },
                  guests: { $sum: "$guestCount" },
                  revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$paidAmount", 0] } },
                },
              },
              { $sort: { bookings: -1, revenue: -1 } },
              { $limit: 5 },
            ],
            upcoming: [
              { $match: { status: { $in: ["Confirmed", "Preparation", "In Progress"] }, eventDate: { $gte: today } } },
              { $sort: { eventDate: 1 } },
              { $limit: 5 },
              { $project: upcomingCard },
            ],
            recentRequests: [
              { $match: { status: "Pending" } },
              { $sort: { createdAt: -1 } },
              { $limit: 5 },
              { $project: { ...upcomingCard, createdAt: 1 } },
            ],
          },
        },
      ])
      .toArray(),
    (await collection("packages"))
      .aggregate([
        { $match: { managerId, isArchived: false } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            available: { $sum: { $cond: [{ $and: ["$isAvailable", "$isVisible"] }, 1, 0] } },
            paused: { $sum: { $cond: ["$isAvailable", 0, 1] } },
            hidden: { $sum: { $cond: ["$isVisible", 0, 1] } },
          },
        },
      ])
      .toArray(),
    (await collection("reviews"))
      .aggregate([
        { $match: { managerId, isVisible: true } },
        { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ])

  const r = result!
  const byStatus = countsBy(r.byStatus, BOOKING_STATUSES)
  const decided = byStatus.Rejected! + Object.entries(byStatus)
    .filter(([status]) => !["Pending", "Rejected", "Cancelled"].includes(status))
    .reduce((sum, [, n]) => sum + n, 0)
  res.json({
    totals: {
      bookings: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      pendingRequests: byStatus.Pending!,
      upcomingEvents: r.upcomingCount[0]?.count ?? 0,
      ongoingEvents: byStatus["In Progress"]!,
      completedEvents: byStatus.Completed!,
      revenue: r.revenue[0]?.total ?? 0,
      paidEvents: r.revenue[0]?.count ?? 0,
      guestsServed: r.revenue[0]?.guests ?? 0,
      acceptanceRate: decided ? Math.round(((decided - byStatus.Rejected!) / decided) * 100) : 0,
    },
    awaitingPayment: { count: r.awaiting[0]?.count ?? 0, amount: r.awaiting[0]?.amount ?? 0 },
    packages: {
      total: packageStats?.total ?? 0,
      available: packageStats?.available ?? 0,
      paused: packageStats?.paused ?? 0,
      hidden: packageStats?.hidden ?? 0,
    },
    rating: { average: round1(ratingStats?.average), count: ratingStats?.count ?? 0 },
    byStatus,
    byEventType: countsBy(r.byEventType, EVENT_TYPES),
    monthlyRevenue: fillMonths(r.monthly, months, { revenue: 0, events: 0 }),
    monthlyRequests: fillMonths(r.monthlyRequests, months, { requests: 0, accepted: 0 }),
    topPackages: r.topPackages.map(({ _id, ...pkg }: Document) => ({ packageId: _id, ...pkg })),
    upcoming: r.upcoming,
    recentRequests: r.recentRequests,
  })
})
