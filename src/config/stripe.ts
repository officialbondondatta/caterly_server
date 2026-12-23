import Stripe from "stripe"

let client: Stripe | undefined

export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set.")
  client ??= new Stripe(key, { maxNetworkRetries: 2 })
  return client
}
