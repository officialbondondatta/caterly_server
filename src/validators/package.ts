import { ObjectId } from "mongodb"
import { z } from "zod"
import { MENU_CATEGORIES } from "../types/package.js"
import { cloudinaryImage } from "../utils/validate.js"

const objectIdString = (label: string) =>
  z.string({ error: `Choose a ${label}.` }).refine((value) => ObjectId.isValid(value) && /^[a-f0-9]{24}$/i.test(value), `Invalid ${label}.`)

export const menuItemSchema = z.object({
  _id: objectIdString("menu item id").optional(),
  name: z.string({ error: "Enter a name for each menu item." }).trim().min(2, "Menu item name is too short.").max(80),
  description: z
    .string({ error: "Add a short description for each menu item." })
    .trim()
    .min(5, "Add a short description for each menu item.")
    .max(200, "Keep menu item descriptions under 200 characters."),
  category: z.enum(MENU_CATEGORIES, { error: "Choose a food category for each menu item." }),
  image: cloudinaryImage.nullish(),
})

export const packageSchema = z.object({
  name: z.string({ error: "Enter a package name." }).trim().min(3, "Package name must be at least 3 characters.").max(100),
  description: z
    .string({ error: "Enter a package description." })
    .trim()
    .min(20, "Description must be at least 20 characters.")
    .max(600, "Keep the description under 600 characters."),
  additionalInfo: z.string().trim().max(1000, "Keep additional info under 1000 characters.").optional().default(""),
  categoryId: objectIdString("category"),
  image: cloudinaryImage,
  gallery: z.array(cloudinaryImage).max(4, "Add up to 4 extra photos.").optional().default([]),
  pricePerPerson: z.coerce
    .number({ error: "Enter a price per person." })
    .int("Use a whole number for the price.")
    .min(50, "Price per person must be at least 50 BDT.")
    .max(100000, "Price per person looks too high."),
  minGuests: z.coerce
    .number({ error: "Enter the minimum guest count." })
    .int("Use a whole number of guests.")
    .min(10, "Minimum guests must be at least 10.")
    .max(5000, "Minimum guests cannot be more than 5000."),
  menuItems: z
    .array(menuItemSchema, { error: "Add at least 3 menu items." })
    .min(3, "Add at least 3 menu items.")
    .max(40, "A package can have up to 40 menu items."),
})

export type PackageInput = z.infer<typeof packageSchema>

// Keeps existing menu item ids so edits don't change them; new items get fresh ids.
export function toMenuItems(items: PackageInput["menuItems"]) {
  return items.map(({ _id, image, ...item }) => ({
    ...item,
    image: image ?? null,
    _id: _id ? new ObjectId(_id) : new ObjectId(),
  }))
}
