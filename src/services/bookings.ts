import { ObjectId } from "mongodb"
import { collection } from "../config/db.js"
import { ApiError } from "../utils/api-error.js"
import { publicPackageFilter } from "./packages.js"

// The one place a booking amount is calculated. The price always comes from the database.
export async function priceBooking(packageId: string, guestCount: number) {
  const packages = await collection("packages")
  const pkg = await packages.findOne({ _id: new ObjectId(packageId), ...publicPackageFilter })
  if (!pkg) throw ApiError.notFound("This package is not taking bookings right now.")

  if (guestCount < pkg.minGuests) {
    throw ApiError.badRequest(`This package needs at least ${pkg.minGuests} guests.`, {
      guestCount: `Minimum ${pkg.minGuests} guests.`,
    })
  }

  const pricePerPerson: number = pkg.pricePerPerson
  return { pkg, pricePerPerson, guestCount, totalAmount: pricePerPerson * guestCount }
}
