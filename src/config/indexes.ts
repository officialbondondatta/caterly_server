import type { Db } from "mongodb"

// createIndex is a no-op when the index already exists, so this is safe on every cold start.
export async function ensureIndexes(db: Db) {
  await db.collection("categories").createIndex({ slug: 1 }, { unique: true })

  const packages = db.collection("packages")
  await packages.createIndex({ isVisible: 1, isArchived: 1, isAvailable: 1, pricePerPerson: 1 })
  await packages.createIndex({ categoryId: 1 })
  await packages.createIndex({ managerId: 1, createdAt: -1 })
  await packages.createIndex({ isFeatured: -1, bookingCount: -1 })

  const bookings = db.collection("bookings")
  await bookings.createIndex({ customerId: 1, createdAt: -1 })
  await bookings.createIndex({ managerId: 1, status: 1, eventDate: 1 })
  await bookings.createIndex({ packageId: 1 })
  await bookings.createIndex({ status: 1, paymentStatus: 1 })
}
