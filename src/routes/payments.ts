import { Router } from "express"
import { randomBytes } from "node:crypto"
import { ObjectId } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { clientBaseUrl, stripe, stripeCurrency } from "../config/stripe.js"
import { verifyCustomer, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { parse } from "../utils/validate.js"

export const paymentsRouter = Router()

function newTransactionId() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  return `CTL-${day}-${randomBytes(4).toString("hex").toUpperCase()}`
}

// Starts a Stripe Checkout for the full booking amount. Allowed only once the event is Completed.
paymentsRouter.post("/checkout", verifyToken, verifyCustomer, async (req, res) => {
  const { bookingId } = parse(z.object({ bookingId: z.string({ error: "Choose a booking." }) }), req.body ?? {})
  const _id = toObjectId(bookingId, "booking id")
  const customerId = new ObjectId(req.user!.id)

  const bookings = await collection("bookings")
  const booking = await bookings.findOne({ _id, customerId })
  if (!booking) throw ApiError.notFound("Booking not found.")
  if (booking.paymentStatus === "Paid") throw ApiError.conflict("This booking is already paid.")
  if (booking.status !== "Completed") {
    throw ApiError.badRequest("You can pay once the caterer marks the event as completed.")
  }

  const payments = await collection("payments")

  // Reuse an open checkout instead of creating a second one for the same booking.
  const pending = await payments.findOne({ bookingId: _id, status: "Pending" })
  if (pending) {
    const session = await stripe().checkout.sessions.retrieve(pending.stripeSessionId)
    if (session.status === "open" && session.url) {
      res.json({ url: session.url, transactionId: pending.transactionId, reused: true })
      return
    }
    if (session.status === "complete") {
      throw ApiError.conflict("Your payment is being confirmed. Refresh the booking in a moment.")
    }
    await payments.updateOne(
      { _id: pending._id, status: "Pending" },
      { $set: { status: "Failed", failureReason: "Checkout expired", updatedAt: new Date() } }
    )
  }

  // The amount comes from the booking record, which the server priced. Nothing from the request is used.
  const amount: number = booking.totalAmount
  const paymentId = new ObjectId()
  const transactionId = newTransactionId()
  const now = new Date()

  const session = await stripe().checkout.sessions.create(
    {
      mode: "payment",
      customer_email: booking.customerEmail,
      client_reference_id: String(_id),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: stripeCurrency,
            unit_amount: Math.round(amount * 100),
            product_data: {
              name: booking.packageSnapshot.name,
              description: `${booking.guestCount} guests × ${booking.pricePerPerson} BDT · ${booking.packageSnapshot.businessName}`,
            },
          },
        },
      ],
      metadata: { bookingId: String(_id), paymentId: String(paymentId), transactionId },
      payment_intent_data: { metadata: { bookingId: String(_id), transactionId } },
      success_url: `${clientBaseUrl()}/dashboard/customer/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientBaseUrl()}/dashboard/customer/bookings/${_id}?payment=cancelled`,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    },
    { idempotencyKey: `checkout-${paymentId}` }
  )

  try {
    await payments.insertOne({
      _id: paymentId,
      transactionId,
      bookingId: _id,
      customerId,
      managerId: booking.managerId,
      customerName: booking.customerName,
      customerEmail: booking.customerEmail,
      packageName: booking.packageSnapshot.name,
      amount,
      currency: stripeCurrency.toUpperCase(),
      method: "Stripe Card",
      status: "Pending",
      stripeSessionId: session.id,
      createdAt: now,
      updatedAt: now,
    })
  } catch (error) {
    // Another request created a pending checkout at the same moment (unique index). Close ours.
    await stripe().checkout.sessions.expire(session.id).catch(() => undefined)
    throw error
  }

  res.status(201).json({ url: session.url, transactionId })
})
