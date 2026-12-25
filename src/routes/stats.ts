import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyCustomer, verifyManager, verifyToken } from "../middleware/auth.js"
import { parse } from "../utils/validate.js"
import { BOOKING_STATUSES, EVENT_TYPES } from "../types/booking.js"
import { ROLES } from "../types/auth.js"
import { TRANSACTION_STATUSES } from "../types/payment.js"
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

// Accepted by the caterer and not finished yet.
const confirmedStatuses = ["Confirmed", "Preparation", "In Progress"] as const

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
          recent: [
            { $sort: { createdAt: -1 } },
            { $limit: 5 },
            { $project: { ...upcomingCard, paymentStatus: 1, createdAt: 1 } },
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
      upcoming: byStatus.Pending! + confirmedStatuses.reduce((sum, s) => sum + byStatus[s]!, 0),
      pending: byStatus.Pending!,
      confirmed: confirmedStatuses.reduce((sum, s) => sum + byStatus[s]!, 0),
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
    recent: r.recent,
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
      confirmedBookings: confirmedStatuses.reduce((sum, s) => sum + byStatus[s]!, 0),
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

statsRouter.get("/admin", verifyAdmin, async (req, res) => {
  const { months } = parse(monthsQuery, req.query)
  const since = monthsBack(months)
  const live = { status: { $nin: ["Rejected", "Cancelled"] } }

  const [[users], [packages], categoryCount, [bookings], [payments]] = await Promise.all([
    (await collection("user"))
      .aggregate([
        {
          $facet: {
            byRole: [{ $group: { _id: "$role", count: { $sum: 1 } } }],
            inactive: [{ $match: { isActive: false } }, { $count: "count" }],
            monthly: [
              { $match: { createdAt: { $gte: since } } },
              {
                $group: {
                  _id: monthKey("$createdAt"),
                  signups: { $sum: 1 },
                  customers: { $sum: { $cond: [{ $eq: ["$role", "Customer"] }, 1, 0] } },
                },
              },
            ],
          },
        },
      ])
      .toArray(),
    (await collection("packages"))
      .aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: { $cond: ["$isArchived", 0, 1] } },
            listed: {
              $sum: {
                $cond: [{ $and: ["$isVisible", "$isAvailable", { $not: ["$isArchived"] }, { $ne: ["$managerInactive", true] }] }, 1, 0],
              },
            },
            hidden: { $sum: { $cond: [{ $and: [{ $not: ["$isVisible"] }, { $not: ["$isArchived"] }] }, 1, 0] } },
            featured: { $sum: { $cond: [{ $and: ["$isFeatured", { $not: ["$isArchived"] }] }, 1, 0] } },
            archived: { $sum: { $cond: ["$isArchived", 1, 0] } },
            averagePrice: { $avg: { $cond: ["$isArchived", null, "$pricePerPerson"] } },
          },
        },
      ])
      .toArray(),
    (await collection("categories")).countDocuments(),
    (await collection("bookings"))
      .aggregate([
        {
          $facet: {
            byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            byEventType: [{ $match: live }, { $group: { _id: "$eventType", count: { $sum: 1 } } }],
            monthly: [
              { $match: { createdAt: { $gte: since } } },
              {
                $group: {
                  _id: monthKey("$createdAt"),
                  bookings: { $sum: 1 },
                  guests: { $sum: "$guestCount" },
                  value: { $sum: { $cond: [{ $in: ["$status", ["Rejected", "Cancelled"]] }, 0, "$totalAmount"] } },
                },
              },
            ],
            awaiting: [
              { $match: { status: "Completed", paymentStatus: { $ne: "Paid" } } },
              { $sort: { completedAt: 1 } },
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  amount: { $sum: "$totalAmount" },
                  bookings: {
                    $push: {
                      _id: "$_id",
                      customerName: "$customerName",
                      packageName: "$packageSnapshot.name",
                      businessName: "$packageSnapshot.businessName",
                      totalAmount: "$totalAmount",
                      eventDate: "$eventDate",
                      completedAt: "$completedAt",
                    },
                  },
                },
              },
              { $set: { bookings: { $slice: ["$bookings", 5] } } },
            ],
            topPackages: [
              { $match: live },
              {
                $group: {
                  _id: "$packageId",
                  name: { $last: "$packageSnapshot.name" },
                  businessName: { $last: "$packageSnapshot.businessName" },
                  bookings: { $sum: 1 },
                  guests: { $sum: "$guestCount" },
                  revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$paidAmount", 0] } },
                },
              },
              { $sort: { bookings: -1, revenue: -1 } },
              { $limit: 5 },
              { $lookup: { from: "packages", localField: "_id", foreignField: "_id", pipeline: [{ $project: { rating: 1, image: 1 } }], as: "pkg" } },
              { $set: { rating: { $first: "$pkg.rating" }, image: { $first: "$pkg.image" }, packageId: "$_id" } },
              { $project: { pkg: 0, _id: 0 } },
            ],
            byCategory: [
              { $match: live },
              {
                $group: {
                  _id: "$packageSnapshot.categoryName",
                  bookings: { $sum: 1 },
                  revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$paidAmount", 0] } },
                },
              },
              { $sort: { bookings: -1 } },
              { $project: { _id: 0, name: "$_id", bookings: 1, revenue: 1 } },
            ],
            byManager: [
              {
                $group: {
                  _id: "$managerId",
                  bookings: { $sum: 1 },
                  completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
                  pending: { $sum: { $cond: [{ $eq: ["$status", "Pending"] }, 1, 0] } },
                  revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, "$paidAmount", 0] } },
                },
              },
              { $sort: { revenue: -1, bookings: -1 } },
              {
                $lookup: {
                  from: "user",
                  localField: "_id",
                  foreignField: "_id",
                  pipeline: [{ $project: { name: 1, businessName: 1, isActive: 1 } }],
                  as: "manager",
                },
              },
              {
                $lookup: {
                  from: "reviews",
                  localField: "_id",
                  foreignField: "managerId",
                  pipeline: [{ $match: { isVisible: true } }, { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }],
                  as: "rating",
                },
              },
              {
                $project: {
                  _id: 0,
                  managerId: "$_id",
                  name: { $first: "$manager.name" },
                  businessName: { $first: "$manager.businessName" },
                  isActive: { $ne: [{ $first: "$manager.isActive" }, false] },
                  bookings: 1,
                  completed: 1,
                  pending: 1,
                  revenue: 1,
                  rating: { $round: [{ $ifNull: [{ $first: "$rating.average" }, 0] }, 1] },
                  reviews: { $ifNull: [{ $first: "$rating.count" }, 0] },
                },
              },
            ],
            recent: [
              { $sort: { createdAt: -1 } },
              { $limit: 6 },
              {
                $project: {
                  customerName: 1,
                  packageSnapshot: { name: 1, businessName: 1 },
                  eventDate: 1,
                  guestCount: 1,
                  totalAmount: 1,
                  status: 1,
                  paymentStatus: 1,
                  createdAt: 1,
                },
              },
            ],
          },
        },
      ])
      .toArray(),
    (await collection("payments"))
      .aggregate([
        {
          $facet: {
            byStatus: [{ $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } }],
            monthly: [
              { $match: { status: "Paid", paidAt: { $gte: since } } },
              { $group: { _id: monthKey("$paidAt"), revenue: { $sum: "$amount" }, transactions: { $sum: 1 } } },
            ],
          },
        },
      ])
      .toArray(),
  ])

  const byRole = countsBy(users!.byRole, ROLES)
  const byStatus = countsBy(bookings!.byStatus, BOOKING_STATUSES)
  const paymentRows = payments!.byStatus as Document[]
  const transactions = countsBy(paymentRows, TRANSACTION_STATUSES)
  const paid = paymentRows.find((row) => row._id === "Paid")
  const refunded = paymentRows.find((row) => row._id === "Refunded")
  const awaiting = bookings!.awaiting[0]

  res.json({
    totals: {
      users: Object.values(byRole).reduce((sum, n) => sum + n, 0),
      customers: byRole.Customer!,
      managers: byRole["Catering Manager"]!,
      admins: byRole.Admin!,
      inactiveUsers: users!.inactive[0]?.count ?? 0,
      packages: packages?.total ?? 0,
      categories: categoryCount,
      bookings: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      completedEvents: byStatus.Completed!,
      revenue: paid?.amount ?? 0,
      paidTransactions: paid?.count ?? 0,
      averageOrder: paid?.count ? Math.round(paid.amount / paid.count) : 0,
      refunded: refunded?.amount ?? 0,
    },
    packages: {
      total: packages?.total ?? 0,
      listed: packages?.listed ?? 0,
      hidden: packages?.hidden ?? 0,
      featured: packages?.featured ?? 0,
      archived: packages?.archived ?? 0,
      averagePrice: Math.round(packages?.averagePrice ?? 0),
    },
    awaitingPayment: { count: awaiting?.count ?? 0, amount: awaiting?.amount ?? 0, bookings: awaiting?.bookings ?? [] },
    byRole,
    byStatus,
    byEventType: countsBy(bookings!.byEventType, EVENT_TYPES),
    transactions,
    monthlyRevenue: fillMonths(payments!.monthly, months, { revenue: 0, transactions: 0 }),
    monthlyBookings: fillMonths(bookings!.monthly, months, { bookings: 0, guests: 0, value: 0 }),
    monthlySignups: fillMonths(users!.monthly, months, { signups: 0, customers: 0 }),
    topPackages: bookings!.topPackages,
    byCategory: bookings!.byCategory,
    byManager: bookings!.byManager,
    recentBookings: bookings!.recent,
  })
})
