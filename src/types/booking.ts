import type { ObjectId } from "mongodb"
import type { MenuItem } from "./package.js"

export const BOOKING_STATUSES = [
  "Pending",
  "Confirmed",
  "Preparation",
  "In Progress",
  "Completed",
  "Rejected",
  "Cancelled",
] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

// "Unpaid" on a Completed booking is what the dashboards show as Awaiting Payment.
export const PAYMENT_STATUSES = ["Unpaid", "Pending", "Paid", "Failed", "Refunded"] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export const EVENT_TYPES = ["Wedding", "Birthday", "Corporate", "Family Gathering", "Outdoor Event", "Other"] as const

export interface Booking {
  _id: ObjectId
  customerId: ObjectId
  customerName: string
  customerEmail: string
  contactPhone: string
  managerId: ObjectId
  packageId: ObjectId
  // Copy of the package at booking time, so later edits or archiving don't change this record.
  packageSnapshot: {
    name: string
    image: string
    categoryName: string
    businessName: string
    pricePerPerson: number
    minGuests: number
    menuItems: MenuItem[]
  }
  eventType: (typeof EVENT_TYPES)[number]
  eventDate: Date
  eventTime: string
  location: string
  guestCount: number
  specialRequests: string
  pricePerPerson: number
  totalAmount: number
  status: BookingStatus
  paymentStatus: PaymentStatus
  statusHistory: { status: BookingStatus; at: Date; by: ObjectId; note?: string }[]
  cancelReason?: string
  // Unset when the customer cancelled their own request.
  cancelledBy?: "Admin"
  createdAt: Date
  updatedAt: Date
}
