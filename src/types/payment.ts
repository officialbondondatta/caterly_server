import type { ObjectId } from "mongodb"

export const TRANSACTION_STATUSES = ["Pending", "Paid", "Failed", "Refunded"] as const
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number]

export interface Payment {
  _id: ObjectId
  transactionId: string // ours, shown to users, e.g. CTL-20261223-8F3K2Q1A
  bookingId: ObjectId
  customerId: ObjectId
  managerId: ObjectId
  customerName: string
  customerEmail: string
  packageName: string
  amount: number
  currency: string
  method: string
  status: TransactionStatus
  stripeSessionId: string
  stripePaymentIntentId?: string
  failureReason?: string
  refundedAt?: Date
  paidAt?: Date
  createdAt: Date
  updatedAt: Date
}
