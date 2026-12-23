import type { Document, ObjectId } from "mongodb"
import { collection } from "../config/db.js"

// managerInactive is set on every package of a deactivated manager, so the admin's own
// visibility choice (isVisible) is kept when the manager is reactivated.
export const listedFilter = { isVisible: true, isArchived: false, managerInactive: { $ne: true } }

// Shown in listings: listed and open for bookings.
export const publicPackageFilter = { ...listedFilter, isAvailable: true }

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

// Packages with booking history are archived, not deleted, so past bookings still show their package.
export async function removePackage(filter: Document & { _id: ObjectId }) {
  const packages = await collection("packages")
  const bookings = await collection("bookings")
  const existing = await packages.findOne(filter, { projection: { _id: 1 } })
  if (!existing) return null

  if (await bookings.countDocuments({ packageId: existing._id }, { limit: 1 })) {
    await packages.updateOne(
      { _id: existing._id },
      {
        $set: {
          isArchived: true,
          isAvailable: false,
          isFeatured: false,
          archivedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    )
    return { archived: true }
  }

  await packages.deleteOne({ _id: existing._id })
  return { archived: false }
}
