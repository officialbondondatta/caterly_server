import type Stripe from "stripe"
import { MongoServerError, ObjectId, type Document, type WithId } from "mongodb"
import { randomBytes } from "node:crypto"
import { collection } from "../config/db.js"
import { stripe } from "../config/stripe.js"
import { bdt, customerBookingLink, notify } from "./notifications.js"

type CheckoutSession = Stripe.Checkout.Session

export function newTransactionId() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  return `CTL-${day}-${randomBytes(4).toString("hex").toUpperCase()}`
}

function describeMethod(session: CheckoutSession) {
  const intent = session.payment_intent
  if (intent && typeof intent === "object") {
    const charge = intent.latest_charge
    const card = charge && typeof charge === "object" ? charge.payment_method_details?.card : undefined
    if (card?.last4) return `Card (${(card.brand ?? "card").toUpperCase()} •••• ${card.last4})`
  }
  return "Stripe Card"
}

function intentId(session: CheckoutSession) {
  return typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id
}

async function refund(session: CheckoutSession) {
  const id = intentId(session)
  if (!id) return false
  try {
    await stripe().refunds.create({ payment_intent: id }, { idempotencyKey: `refund-${session.id}` })
    return true
  } catch (error) {
    console.error(`Refund failed for ${session.id}: ${error instanceof Error ? error.message : error}`)
    return false
  }
}

const paymentProjection = {
  transactionId: 1,
  bookingId: 1,
  packageName: 1,
  amount: 1,
  currency: 1,
  method: 1,
  status: 1,
  failureReason: 1,
  paidAt: 1,
  createdAt: 1,
}

export type VerifyResult = {
  status: "Paid" | "Pending" | "Failed" | "Refunded"
  message: string
  payment: Document | null
}

/**
 * Records the outcome of a Stripe Checkout session for a booking. Safe to call any number of times
 * for the same session: the first call writes the transaction, later calls return it.
 */
export async function recordCheckout(session: CheckoutSession, booking: WithId<Document>): Promise<VerifyResult> {
  const payments = await collection("payments")
  const bookings = await collection("bookings")

  const existing = await payments.findOne({ stripeSessionId: session.id }, { projection: paymentProjection })
  if (existing) {
    if (existing.status === "Paid") await markBookingPaid(existing)
    return { status: existing.status, message: messageFor(existing.status, existing.failureReason), payment: existing }
  }

  if (session.status === "open") {
    return { status: "Pending", message: messageFor("Pending"), payment: null }
  }

  const now = new Date()
  const base = {
    transactionId: newTransactionId(),
    bookingId: booking._id,
    customerId: booking.customerId,
    managerId: booking.managerId,
    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    packageName: booking.packageSnapshot.name,
    amount: booking.totalAmount,
    currency: (session.currency ?? "bdt").toUpperCase(),
    method: describeMethod(session),
    stripeSessionId: session.id,
    stripePaymentIntentId: intentId(session),
    createdAt: now,
    updatedAt: now,
  }

  async function save(status: VerifyResult["status"], extra: Document = {}) {
    const doc = { _id: new ObjectId(), ...base, status, ...extra }
    try {
      await payments.insertOne(doc)
    } catch (error) {
      // A parallel request for the same session already saved it.
      if (error instanceof MongoServerError && error.code === 11000) {
        const saved = await payments.findOne({ stripeSessionId: session.id }, { projection: paymentProjection })
        if (saved) return saved
      }
      throw error
    }
    return doc
  }

  // Money was taken but can't be applied to the booking: refund it and keep a record.
  async function refundAndRecord(problem: string): Promise<VerifyResult> {
    const refunded = await refund(session)
    const reason = refunded ? problem : `${problem}. Automatic refund failed`
    const payment = await save(refunded ? "Refunded" : "Failed", {
      failureReason: reason,
      ...(refunded && { refundedAt: now }),
    })
    if (refunded) {
      await notify(booking.customerId, {
        type: "payment",
        title: "Payment refunded",
        message: `${problem}. We refunded ${bdt(booking.totalAmount)} to your card.`,
        link: customerBookingLink(booking._id),
      })
    }
    return { status: payment.status, message: messageFor(payment.status, reason), payment: pick(payment) }
  }

  const paid = session.status === "complete" && session.payment_status === "paid"
  if (!paid) {
    const reason = session.status === "expired" ? "Checkout expired or was cancelled" : "Payment was not completed"
    const payment = await save("Failed", { failureReason: reason })
    return { status: "Failed", message: messageFor("Failed", reason), payment: pick(payment) }
  }

  // Money was taken. Anything that doesn't match the booking is refunded rather than accepted.
  const expectedAmount = Math.round(booking.totalAmount * 100)
  let problem: string | null = null
  if (session.amount_total !== expectedAmount) problem = "Amount did not match the booking total"
  else if (booking.status !== "Completed") problem = "Booking was not completed when paid"
  else if (booking.paymentStatus === "Paid") problem = "Booking was already paid"

  if (problem) return refundAndRecord(problem)

  let payment: Document
  try {
    payment = await save("Paid", { paidAt: now })
  } catch (error) {
    // The unique "one paid payment per booking" index caught a second successful payment.
    if (error instanceof MongoServerError && error.code === 11000) return refundAndRecord("Booking was already paid")
    throw error
  }

  await markBookingPaid(payment)
  await Promise.all([
    notify(booking.customerId, {
      type: "payment",
      title: "Payment successful",
      message: `You paid ${bdt(payment.amount)} for ${booking.packageSnapshot.name}. Transaction ${payment.transactionId}.`,
      link: customerBookingLink(booking._id),
    }),
    notify(booking.managerId, {
      type: "payment",
      title: "Payment received",
      message: `${booking.customerName} paid ${bdt(payment.amount)} for ${booking.packageSnapshot.name}.`,
      link: "/dashboard/manager/payments",
    }),
  ])
  return { status: "Paid", message: messageFor("Paid"), payment: pick(payment) }
}

async function markBookingPaid(payment: Document) {
  const bookings = await collection("bookings")
  await bookings.updateOne(
    { _id: payment.bookingId, paymentStatus: { $ne: "Paid" } },
    {
      $set: {
        paymentStatus: "Paid",
        paidAt: payment.paidAt ?? new Date(),
        transactionId: payment.transactionId,
        paidAmount: payment.amount,
        updatedAt: new Date(),
      },
    }
  )
}

function pick(doc: Document) {
  return Object.fromEntries(Object.keys(paymentProjection).map((key) => [key, doc[key]]).concat([["_id", doc._id]]))
}

function messageFor(status: string, reason?: string) {
  switch (status) {
    case "Paid":
      return "Payment successful. Thank you!"
    case "Refunded":
      return `${reason ?? "This payment could not be applied"}. The charge has been refunded.`
    case "Failed":
      if (reason?.endsWith("Automatic refund failed")) {
        return "We received this payment but could not apply it to your booking. Contact support and we will refund you."
      }
      return reason === "Checkout expired or was cancelled"
        ? "Checkout was not completed. You have not been charged."
        : `The payment did not go through${reason ? `: ${reason.toLowerCase()}` : ""}.`
    default:
      return "Your payment is still processing."
  }
}
