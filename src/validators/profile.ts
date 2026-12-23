import { z } from "zod"

export const phone = z
  .string({ error: "Enter a phone number." })
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number.")

export const profileSchema = z
  .object({
    name: z
      .string({ error: "Enter your name." })
      .trim()
      .min(2, "Name needs at least 2 characters.")
      .max(60, "Keep the name under 60 characters."),
    image: z.string().trim().max(500).optional(),
    phone: z.union([phone, z.literal("")]).optional(),
  })
  .partial({ name: true })

export const businessSchema = z.object({
  businessName: z
    .string({ error: "Enter your business name." })
    .trim()
    .min(2, "Business name needs at least 2 characters.")
    .max(80, "Keep the business name under 80 characters."),
  businessDescription: z
    .string({ error: "Describe your business." })
    .trim()
    .min(20, "Write at least 20 characters about your business.")
    .max(600, "Keep the description under 600 characters."),
  businessPhone: phone,
  businessAddress: z
    .string({ error: "Enter your business address." })
    .trim()
    .min(8, "Enter the full address.")
    .max(200, "Keep the address under 200 characters."),
  businessImage: z.string().trim().max(500).optional(),
})
