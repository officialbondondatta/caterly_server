import { Router } from "express"
import { ObjectId } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { parse } from "../utils/validate.js"

export const notificationsRouter = Router()
notificationsRouter.use(verifyToken)

notificationsRouter.get("/", async (req, res) => {
  const q = parse(
    z.object({
      unread: z.enum(["true", "false"]).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(15),
    }),
    req.query
  )
  const userId = new ObjectId(req.user!.id)
  const match = { userId, ...(q.unread === "true" && { read: false }) }
  const notifications = await collection("notifications")
  const [items, total, unread] = await Promise.all([
    notifications
      .find(match)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .project({ userId: 0 })
      .toArray(),
    notifications.countDocuments(match),
    notifications.countDocuments({ userId, read: false }),
  ])
  res.json({ notifications: items, total, unread, page: q.page, totalPages: Math.ceil(total / q.limit) })
})

notificationsRouter.get("/unread-count", async (req, res) => {
  const notifications = await collection("notifications")
  const unread = await notifications.countDocuments({ userId: new ObjectId(req.user!.id), read: false })
  res.json({ unread })
})

notificationsRouter.patch("/read-all", async (req, res) => {
  const notifications = await collection("notifications")
  const { modifiedCount } = await notifications.updateMany(
    { userId: new ObjectId(req.user!.id), read: false },
    { $set: { read: true, readAt: new Date() } }
  )
  res.json({ message: "All notifications marked as read.", updated: modifiedCount })
})

notificationsRouter.patch("/:id/read", async (req, res) => {
  const notifications = await collection("notifications")
  const result = await notifications.updateOne(
    { _id: toObjectId(req.params.id, "notification id"), userId: new ObjectId(req.user!.id) },
    { $set: { read: true, readAt: new Date() } }
  )
  if (!result.matchedCount) throw ApiError.notFound("Notification not found.")
  res.json({ message: "Marked as read." })
})

notificationsRouter.delete("/:id", async (req, res) => {
  const notifications = await collection("notifications")
  const result = await notifications.deleteOne({
    _id: toObjectId(req.params.id, "notification id"),
    userId: new ObjectId(req.user!.id),
  })
  if (!result.deletedCount) throw ApiError.notFound("Notification not found.")
  res.json({ message: "Notification removed." })
})
