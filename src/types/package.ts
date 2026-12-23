import type { ObjectId } from "mongodb"

export const MENU_CATEGORIES = ["Appetizer", "Main Course", "Side Dish", "Dessert", "Beverage"] as const
export type MenuCategory = (typeof MENU_CATEGORIES)[number]

export interface MenuItem {
  _id: ObjectId
  name: string
  description: string
  category: MenuCategory
  image?: string | null
}

export interface CateringPackage {
  _id: ObjectId
  name: string
  description: string
  additionalInfo?: string
  categoryId: ObjectId
  managerId: ObjectId
  image: string
  gallery: string[]
  pricePerPerson: number
  minGuests: number
  menuItems: MenuItem[]
  isAvailable: boolean // manager toggles when fully booked
  isVisible: boolean // admin moderation
  isFeatured: boolean
  isArchived: boolean // set instead of deleting when bookings reference it
  bookingCount: number
  rating: { average: number; count: number }
  createdAt: Date
  updatedAt: Date
}
