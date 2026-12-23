import type { ObjectId } from "mongodb"
import { collection } from "../config/db.js"

// Recomputes a package's average from its visible reviews, so the stored rating never drifts.
export async function refreshPackageRating(packageId: ObjectId) {
  const reviews = await collection("reviews")
  const [stats] = await reviews
    .aggregate([
      { $match: { packageId, isVisible: true } },
      { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray()
  const packages = await collection("packages")
  await packages.updateOne(
    { _id: packageId },
    { $set: { rating: { average: stats ? Math.round(stats.average * 10) / 10 : 0, count: stats?.count ?? 0 } } }
  )
}
