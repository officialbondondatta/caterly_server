import { z } from "zod"
import { ApiError } from "./api-error.js"

// Parses input with a zod schema; on failure throws a 400 with one message per field.
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data)
  if (result.success) return result.data

  const errors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "body"
    errors[key] ??= issue.message
  }
  const first = Object.values(errors)[0]
  throw ApiError.badRequest(first ?? "Please check the form and try again.", errors)
}

// Only images uploaded through our signed Cloudinary flow are accepted for listings.
export const cloudinaryImage = z
  .string({ error: "Upload an image." })
  .trim()
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === "https:" && url.hostname === "res.cloudinary.com"
    } catch {
      return false
    }
  }, "Upload the image through Caterly.")
