import { ObjectId } from "mongodb"
import { z } from "zod"
import { EVENT_TYPES } from "../types/booking.js"

const DAY = 24 * 60 * 60 * 1000

// Dates are calendar days (YYYY-MM-DD). Caterers need at least 2 days' notice; bookings open up to a year ahead.
export const eventDate = z
  .string({ error: "Choose an event date." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an event date.")
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((date) => !Number.isNaN(date.getTime()), "Choose a valid date.")
  .refine((date) => {
    const today = new Date()
    today.setUTCHours(0, 0, 0, 0)
    return date.getTime() >= today.getTime() + 2 * DAY
  }, "Book at least 2 days before the event.")
  .refine((date) => date.getTime() <= Date.now() + 366 * DAY, "Bookings open up to one year ahead.")

export const bookingQuoteSchema = z.object({
  packageId: z
    .string({ error: "Choose a package." })
    .refine((value) => ObjectId.isValid(value) && /^[a-f0-9]{24}$/i.test(value), "Choose a package."),
  guestCount: z.coerce
    .number({ error: "Enter the number of guests." })
    .int("Use a whole number of guests.")
    .min(1, "Enter the number of guests.")
    .max(5000, "For more than 5000 guests, contact the caterer directly."),
})

// Price and total are intentionally absent: anything like that in the request is stripped.
export const bookingSchema = bookingQuoteSchema.extend({
  eventType: z.enum(EVENT_TYPES, { error: "Choose the type of event." }),
  eventDate,
  eventTime: z
    .string({ error: "Choose a serving time." })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a serving time."),
  location: z
    .string({ error: "Enter the event address." })
    .trim()
    .min(8, "Enter the full event address.")
    .max(200, "Keep the address under 200 characters."),
  contactPhone: z
    .string({ error: "Enter a contact number." })
    .trim()
    .regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number."),
  specialRequests: z.string().trim().max(500, "Keep special requests under 500 characters.").optional().default(""),
})
