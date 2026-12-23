import { ObjectId } from "mongodb"
import { collection } from "../config/db.js"

export type NotificationType = "booking" | "event" | "payment" | "account"

type NotificationInput = {
  type: NotificationType
  title: string
  message: string
  link?: string
}

// Notifications are a side effect: a failure here is logged and never breaks the action that caused it.
export async function notify(userId: ObjectId | string, input: NotificationInput) {
  try {
    const notifications = await collection("notifications")
    await notifications.insertOne({
      userId: typeof userId === "string" ? new ObjectId(userId) : userId,
      ...input,
      link: input.link ?? null,
      read: false,
      createdAt: new Date(),
    })
  } catch (error) {
    console.error("Could not save notification", error instanceof Error ? error.message : error)
  }
}

export const bdt = (amount: number) => `${amount.toLocaleString("en-US")} BDT`

export const customerBookingLink = (bookingId: ObjectId | string) => `/dashboard/customer/bookings/${bookingId}`
