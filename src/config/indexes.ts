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

  const payments = db.collection("payments")
  await payments.createIndex({ transactionId: 1 }, { unique: true })
  await payments.createIndex({ stripeSessionId: 1 }, { unique: true })
  // At most one successful payment per booking.
  await payments.createIndex(
    { bookingId: 1 },
    { unique: true, name: "one_paid_per_booking", partialFilterExpression: { status: "Paid" } }
  )
  await payments.createIndex({ customerId: 1, createdAt: -1 })
  await payments.createIndex({ managerId: 1, createdAt: -1 })

  const reviews = db.collection("reviews")
  await reviews.createIndex({ bookingId: 1 }, { unique: true })
  await reviews.createIndex({ packageId: 1, isVisible: 1, createdAt: -1 })
  await reviews.createIndex({ managerId: 1, createdAt: -1 })
  await reviews.createIndex({ isVisible: 1, rating: -1, createdAt: -1 })

  const notifications = db.collection("notifications")
  await notifications.createIndex({ userId: 1, read: 1, createdAt: -1 })
  // Old notifications clean themselves up after 90 days.
  await notifications.createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })
}
