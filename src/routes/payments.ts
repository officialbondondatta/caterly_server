import { Router } from "express"
import { ObjectId } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { stripe } from "../config/stripe.js"
import { verifyCustomer, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"
import { recordCheckout } from "../services/payments.js"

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
