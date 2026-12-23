import { Router, type Request } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { stripe } from "../config/stripe.js"
import { verifyAdmin, verifyCustomer, verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"
import { recordCheckout } from "../services/payments.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { TRANSACTION_STATUSES } from "../types/payment.js"

export const paymentsRouter = Router()

// The Next.js app creates the Stripe Checkout session and sends the customer back with its id.
// Here the session is read from Stripe directly; nothing about the payment is taken from the browser.
paymentsRouter.post("/checkout-verify", verifyToken, verifyCustomer, async (req, res) => {
  const { sessionId } = parse(
    z.object({
      sessionId: z
        .string({ error: "Missing checkout session." })
        .regex(/^cs_[A-Za-z0-9_]+$/, "Invalid checkout session."),
    }),
    req.body ?? {}
  )

  let session
  try {
    session = await stripe().checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] })
  } catch {
    throw ApiError.notFound("Checkout session not found.")
  }

  const bookingId = session.metadata?.bookingId
  if (!bookingId || !ObjectId.isValid(bookingId) || session.metadata?.customerId !== req.user!.id) {
    throw ApiError.notFound("Checkout session not found.")
  }

  const bookings = await collection("bookings")
  const booking = await bookings.findOne({ _id: new ObjectId(bookingId), customerId: new ObjectId(req.user!.id) })
  if (!booking) throw ApiError.notFound("Booking not found.")

  const result = await recordCheckout(session, booking)
  res.json({ ...result, bookingId })
})

const historyQuery = z.object({
  status: z.enum(TRANSACTION_STATUSES).optional(),
  search: z.string().trim().max(80).optional(),
  manager: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

const withBusiness: Document[] = [
  {
    $lookup: {
      from: "user",
      localField: "managerId",
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, businessName: 1, email: 1 } }],
      as: "manager",
    },
  },
  { $set: { manager: { $first: "$manager" } } },
]

const listProjection = {
  transactionId: 1,
  bookingId: 1,
  customerName: 1,
  customerEmail: 1,
  packageName: 1,
  amount: 1,
  currency: 1,
  method: 1,
  status: 1,
  failureReason: 1,
  paidAt: 1,
  createdAt: 1,
  "manager._id": 1,
  "manager.name": 1,
  "manager.businessName": 1,
}

async function listPayments(scope: Document, q: z.infer<typeof historyQuery>) {
  const match: Document = { ...scope }
  if (q.status) match.status = q.status
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" }
    match.$or = [{ customerName: pattern }, { customerEmail: pattern }, { transactionId: pattern }, { packageName: pattern }]
  }

  const payments = await collection("payments")
  const [result] = await payments
    .aggregate([
      { $match: match },
      {
        $facet: {
          items: [
            { $sort: { createdAt: -1 } },
            { $skip: (q.page - 1) * q.limit },
            { $limit: q.limit },
            ...withBusiness,
            { $project: listProjection },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray()
  const total = result?.total[0]?.count ?? 0
  return { payments: result?.items ?? [], total, page: q.page, limit: q.limit, totalPages: Math.ceil(total / q.limit) }
}

// Revenue received, transaction counts by status, and completed bookings still waiting for payment.
async function paymentSummary(paymentScope: Document, bookingScope: Document) {
  const payments = await collection("payments")
  const bookings = await collection("bookings")
  const [byStatus, awaiting] = await Promise.all([
    payments
      .aggregate([{ $match: paymentScope }, { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } }])
      .toArray(),
    bookings
      .aggregate([
        { $match: { ...bookingScope, status: "Completed", paymentStatus: { $ne: "Paid" } } },
        { $sort: { completedAt: 1 } },
        {
          $facet: {
            totals: [{ $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$totalAmount" } } }],
            items: [
              { $limit: 20 },
              {
                $project: {
                  customerName: 1,
                  customerEmail: 1,
                  "packageSnapshot.name": 1,
                  "packageSnapshot.businessName": 1,
                  eventDate: 1,
                  guestCount: 1,
                  totalAmount: 1,
                  completedAt: 1,
                },
              },
            ],
          },
        },
      ])
      .toArray(),
  ])

  const counts = Object.fromEntries(TRANSACTION_STATUSES.map((status) => [status, 0]))
  let revenue = 0
  for (const row of byStatus) {
    counts[row._id] = row.count
    if (row._id === "Paid") revenue = row.amount
  }
  const awaitingTotals = awaiting[0]?.totals[0] ?? { count: 0, amount: 0 }
  return {
    totalRevenue: revenue,
    successfulTransactions: counts.Paid,
    transactionCounts: counts,
    awaitingPayment: { count: awaitingTotals.count, amount: awaitingTotals.amount, bookings: awaiting[0]?.items ?? [] },
  }
}

const me = (req: Request) => new ObjectId(req.user!.id)

paymentsRouter.get("/my", verifyToken, verifyCustomer, async (req, res) => {
  const q = parse(historyQuery, req.query)
  const payments = await collection("payments")
  const [list, paid] = await Promise.all([
    listPayments({ customerId: me(req) }, q),
    payments
      .aggregate([{ $match: { customerId: me(req), status: "Paid" } }, { $group: { _id: null, amount: { $sum: "$amount" } } }])
      .toArray(),
  ])
  res.json({ ...list, totalPaid: paid[0]?.amount ?? 0 })
})

paymentsRouter.get("/manager", verifyToken, verifyManager, async (req, res) => {
  const q = parse(historyQuery, req.query)
  const [list, summary] = await Promise.all([
    listPayments({ managerId: me(req) }, q),
    paymentSummary({ managerId: me(req) }, { managerId: me(req) }),
  ])
  res.json({ ...list, summary })
})

paymentsRouter.get("/admin", verifyToken, verifyAdmin, async (req, res) => {
  const q = parse(historyQuery, req.query)
  const scope: Document = q.manager ? { managerId: toObjectId(q.manager, "manager") } : {}
  const [list, summary] = await Promise.all([listPayments(scope, q), paymentSummary(scope, scope)])
  res.json({ ...list, summary })
})

// One transaction, for its customer, the caterer who was paid, or an admin.
paymentsRouter.get("/:id", verifyToken, async (req, res) => {
  const _id = toObjectId(req.params.id, "transaction id")
  const access: Document =
    req.user!.role === "Admin" ? {} : req.user!.role === "Catering Manager" ? { managerId: me(req) } : { customerId: me(req) }

  const payments = await collection("payments")
  const [payment] = await payments
    .aggregate([
      { $match: { _id, ...access } },
      ...withBusiness,
      {
        $lookup: {
          from: "bookings",
          localField: "bookingId",
          foreignField: "_id",
          pipeline: [
            {
              $project: {
                "packageSnapshot.name": 1,
                "packageSnapshot.image": 1,
                eventType: 1,
                eventDate: 1,
                location: 1,
                guestCount: 1,
                pricePerPerson: 1,
                totalAmount: 1,
                status: 1,
                paymentStatus: 1,
              },
            },
          ],
          as: "booking",
        },
      },
      { $set: { booking: { $first: "$booking" } } },
      { $project: { stripeSessionId: 0, customerId: 0 } },
    ])
    .toArray()
  if (!payment) throw ApiError.notFound("Transaction not found.")
  res.json({ payment })
})
