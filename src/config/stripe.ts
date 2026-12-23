import Stripe from "stripe"
import { env } from "./env.js"

let client: Stripe | undefined

export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set.")
  client ??= new Stripe(key, { maxNetworkRetries: 2 })
  return client
}

export const stripeCurrency = (process.env.STRIPE_CURRENCY ?? "bdt").toLowerCase()

// Customers return to the first CLIENT_URL after checkout.
export const clientBaseUrl = () => env.clientUrls[0] ?? "http://localhost:3000"
