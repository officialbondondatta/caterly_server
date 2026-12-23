import type { Document } from "mongodb"

// Shown to the public: visible, not archived, and open for bookings.
export const publicPackageFilter = { isVisible: true, isArchived: false, isAvailable: true }

export const withCategory: Document[] = [
  {
    $lookup: {
      from: "categories",
      localField: "categoryId",
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, slug: 1, icon: 1 } }],
      as: "category",
    },
  },
  { $set: { category: { $first: "$category" } } },
]

export const withManager: Document[] = [
  {
    $lookup: {
      from: "user",
      localField: "managerId",
      foreignField: "_id",
      pipeline: [
        {
          $project: {
            name: 1,
            image: 1,
            businessName: 1,
            businessDescription: 1,
            businessPhone: 1,
            businessAddress: 1,
            businessImage: 1,
            createdAt: 1,
          },
        },
      ],
      as: "manager",
    },
  },
  { $set: { manager: { $first: "$manager" } } },
]

// Card view: everything a listing card needs, without the full menu.
export const cardProjection = {
  name: 1,
  description: 1,
  image: 1,
  pricePerPerson: 1,
  minGuests: 1,
  category: 1,
  isFeatured: 1,
  isAvailable: 1,
  isVisible: 1,
  isArchived: 1,
  rating: 1,
  bookingCount: 1,
  createdAt: 1,
  menuItemCount: { $size: { $ifNull: ["$menuItems", []] } },
  businessName: { $ifNull: ["$manager.businessName", "$manager.name"] },
}
