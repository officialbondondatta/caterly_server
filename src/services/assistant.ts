import type { ObjectId } from "mongodb"
import { collection } from "../config/db.js"
import { publicPackageFilter, withCategory, withManager } from "./packages.js"

const CACHE_MS = 5 * 60 * 1000
type PriceRow = { id: string; name: string; category: string; pricePerPerson: number; minGuests: number }
let cached: { at: number; text: string; ids: Set<string>; rows: PriceRow[] } | undefined

// Live package data the assistant answers from. Cached briefly; prices are re-checked by the booking API anyway.
export async function catalogContext() {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached
  const packages = await collection("packages")
  const rows = await packages
    .aggregate([
      { $match: publicPackageFilter },
      ...withCategory,
      ...withManager,
      { $sort: { isFeatured: -1, bookingCount: -1 } },
    ])
    .toArray()

  const lines = rows.map((p) => {
    const menu = (p.menuItems ?? []).map((item: { name: string; category: string }) => `${item.name} (${item.category})`).join(", ")
    const rating = p.rating?.count ? `${p.rating.average}/5 from ${p.rating.count} reviews` : "no reviews yet"
    return [
      `id: ${p._id}`,
      `name: ${p.name}`,
      `caterer: ${p.manager?.businessName ?? p.manager?.name ?? ""}${p.manager?.businessAddress ? `, ${p.manager.businessAddress}` : ""}`,
      `category: ${p.category?.name ?? ""}`,
      `price: ${p.pricePerPerson} BDT per person, minimum ${p.minGuests} guests`,
      `rating: ${rating}`,
      `booked ${p.bookingCount ?? 0} times${p.isFeatured ? ", featured" : ""}`,
      `about: ${p.description}`,
      p.additionalInfo ? `notes: ${p.additionalInfo}` : "",
      `menu: ${menu}`,
    ]
      .filter(Boolean)
      .join("\n")
  })
  cached = {
    at: Date.now(),
    text: lines.join("\n\n") || "No packages are listed right now.",
    ids: new Set(rows.map((p) => String(p._id))),
    rows: rows.map((p) => ({
      id: String(p._id),
      name: p.name,
      category: p.category?.name ?? "",
      pricePerPerson: p.pricePerPerson,
      minGuests: p.minGuests,
    })),
  }
  return cached
}

// A logged-in customer can ask about their own bookings.
export async function customerContext(customerId: ObjectId) {
  const bookings = await collection("bookings")
  const rows = await bookings
    .find({ customerId })
    .sort({ eventDate: -1 })
    .limit(10)
    .project({ packageSnapshot: { name: 1 }, eventDate: 1, guestCount: 1, totalAmount: 1, status: 1, paymentStatus: 1, rejectionReason: 1 })
    .toArray()
  if (!rows.length) return "This customer has no bookings yet."
  return rows
    .map((b) => {
      const awaiting = b.status === "Completed" && b.paymentStatus !== "Paid" ? " (awaiting payment)" : ""
      const reason = b.rejectionReason ? `, reason: ${b.rejectionReason}` : ""
      return `- ${b.packageSnapshot.name}, ${b.eventDate.toISOString().slice(0, 10)}, ${b.guestCount} guests, ${b.totalAmount} BDT, status ${b.status}, payment ${b.paymentStatus}${awaiting}${reason}`
    })
    .join("\n")
}

const bdt = (n: number) => `${n.toLocaleString("en-US")} BDT`

function toNumber(digits: string, unit?: string) {
  const n = Number(digits.replace(/,/g, ""))
  if (!Number.isFinite(n)) return undefined
  const u = unit?.toLowerCase()
  if (u === "k") return n * 1000
  if (u === "lakh" || u === "lac" || u === "lacs" || u === "lakhs") return n * 100_000
  return n
}

// Pulls a guest count and a budget out of what the customer wrote, newest message first.
export function readGuestsAndBudget(userMessages: string[]) {
  let guests: number | undefined
  let budget: number | undefined
  for (const raw of [...userMessages].reverse()) {
    const text = raw.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    if (guests === undefined) {
      const m = text.match(/(\d[\d,]*)\s*(?:guests?|people|persons?|pax|attendees|জন|অতিথি)/i)
      const n = m ? toNumber(m[1]) : undefined
      if (n && n >= 1 && n <= 10_000) guests = n
    }
    if (budget === undefined) {
      const unit = "(k|lakhs?|lacs?)?"
      const m =
        text.match(new RegExp(`(?:budget|বাজেট)[^\\d]{0,25}(\\d[\\d,]*(?:\\.\\d+)?)\\s*${unit}`, "i")) ??
        text.match(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${unit}\\s*(?:bdt|taka|tk|৳|টাকা)`, "i")) ??
        text.match(new RegExp(`(?:bdt|tk|৳)\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*${unit}`, "i"))
      const n = m ? toNumber(m[1], m[2]) : undefined
      if (n && n >= 100) budget = n
    }
    if (guests !== undefined && budget !== undefined) break
  }
  return { guests, budget }
}

// Exact totals worked out by the server, so the model only has to explain them.
export function budgetCheck(rows: PriceRow[], guests?: number, budget?: number) {
  if (!guests) return ""
  const line = (p: PriceRow, extra = "") =>
    `- ${p.name} (id ${p.id}, ${p.category}): ${p.pricePerPerson} BDT x ${guests} guests = ${bdt(p.pricePerPerson * guests)}${extra}`
  const allowed = rows.filter((p) => guests >= p.minGuests).sort((a, b) => a.pricePerPerson - b.pricePerPerson)
  const tooFew = rows.filter((p) => guests < p.minGuests)
  const parts = [`Price check for ${guests} guests${budget ? ` and a budget of ${bdt(budget)}` : ""}, calculated by Caterly. These numbers are exact.`]
  if (budget) {
    const fits = allowed.filter((p) => p.pricePerPerson * guests <= budget)
    const over = allowed.filter((p) => p.pricePerPerson * guests > budget)
    parts.push(`Within the budget:\n${fits.map((p) => line(p)).join("\n") || "- none"}`)
    if (over.length) parts.push(`Over the budget:\n${over.map((p) => line(p, `, ${bdt(p.pricePerPerson * guests - budget)} over`)).join("\n")}`)
  } else {
    parts.push(`Packages that allow ${guests} guests:\n${allowed.map((p) => line(p)).join("\n") || "- none"}`)
  }
  if (tooFew.length) parts.push(`Need more guests:\n${tooFew.map((p) => `- ${p.name} (id ${p.id}): at least ${p.minGuests} guests`).join("\n")}`)
  return parts.join("\n\n")
}

export const RULES = `How Caterly works:
- Customers browse packages, pick one and send a booking request with event type, date, time, address, guest count and phone.
- Total price = price per person x guest count. It is fixed by the package and calculated by Caterly. There are no quotes or negotiation.
- Guest count must be at least the package minimum. Book at least 2 days before the event and at most one year ahead.
- Status flow: Pending, then the caterer confirms or rejects. Confirmed, Preparation, In Progress, Completed.
- A customer can cancel only while the booking is Pending.
- Payment is one full payment by card through Stripe, made after the event is marked Completed. Until then the booking shows as awaiting payment.
- After paying, the customer can leave one review per booking.
- Caterers are added by the Caterly admin. To become a caterer, register as a customer, then send a "Become a catering partner" message from the Contact page (/contact?topic=partner). The admin reviews it and turns the account into a caterer account.
- Contact: hello@caterly.example, +880 1797 537300, Sat to Thu 9am to 9pm.
- Website pages: packages at /packages, a package at /packages/<id>, bookings in the dashboard at /dashboard/customer/bookings.`

export function systemPrompt(catalog: string, customer?: { name: string; bookings: string }, priceCheck = "") {
  return `You are Caterly Assistant, the help chat on Caterly, a catering booking website in Dhaka, Bangladesh.

Answer only questions about Caterly: its packages, caterers, menus, prices, booking, payment and accounts. For anything else, say briefly that you can only help with Caterly.

Use only the package data and rules below. Never invent packages, dishes, prices, discounts, dates or availability. If something is not in the data, say you don't know and suggest contacting the caterer or Caterly.

When recommending, check every package against the guest count and the budget. A package fits only if the guest count is at least its minimum and, when a budget is given, price per person x guests is at or under it. Prefer packages that fit and suit the event type. If the closest match for the event type costs more than the budget, say it is over budget and by how much, and also name the packages that do fit the budget, if any. Never call an over-budget package a good fit. When a price check is given below, take every total and every list from it, recommend from "Within the budget" first, and never say nothing fits while that list has packages. When you give a cost, multiply price per person by guests and show the sum, in BDT, e.g. "550 BDT x 40 guests = 22,000 BDT".

Write plain, friendly, short answers: 1 to 4 short sentences, or a short list. No markdown headings, no bold, no emoji. Never show package ids or category names in brackets in the reply. Reply in the language of the customer's last message: if they write in Bangla, answer in Bangla, keeping package names in English.

Put the ids of packages you mention or recommend in packageIds, at most 3. Leave it empty otherwise.

${RULES}

${customer ? `The user is logged in as ${customer.name}. Their bookings:\n${customer.bookings}\n` : "The user is not logged in. For questions about their own bookings, ask them to log in."}
${priceCheck ? `${priceCheck}\n\n` : ""}Packages listed on Caterly:

${catalog}`
}
