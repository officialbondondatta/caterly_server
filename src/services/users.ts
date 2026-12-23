import type { ObjectId } from "mongodb"
import { collection } from "../config/db.js"

export const MANAGER = "Catering Manager"

export const publicUserFields = {
  name: 1,
  email: 1,
  image: 1,
  phone: 1,
  role: 1,
  isActive: 1,
  businessName: 1,
  businessDescription: 1,
  businessPhone: 1,
  businessAddress: 1,
  businessImage: 1,
  createdAt: 1,
}

export const ACTIVE_BOOKING_STATUSES = ["Pending", "Confirmed", "Preparation", "In Progress"]

// Activating or deactivating also lists or hides a manager's packages, and logs a deactivated user out.
export async function setUserActive(_id: ObjectId, isActive: boolean) {
  const users = await collection("user")
  await users.updateOne({ _id }, { $set: { isActive, updatedAt: new Date() } })
  const packages = await collection("packages")
  await packages.updateMany({ managerId: _id }, { $set: { managerInactive: !isActive, updatedAt: new Date() } })
  if (!isActive) await (await collection("session")).deleteMany({ userId: _id })
}
