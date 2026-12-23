import { Router } from "express"
import { ObjectId } from "mongodb"
import { collection } from "../config/db.js"
import { verifyManager, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { cloudinaryImage, parse } from "../utils/validate.js"
import { businessSchema, profileSchema } from "../validators/profile.js"
import { publicUserFields } from "../services/users.js"

export const profileRouter = Router()
profileRouter.use(verifyToken)

async function loadProfile(_id: ObjectId) {
  const users = await collection("user")
  const user = await users.findOne({ _id }, { projection: publicUserFields })
  if (!user) throw ApiError.notFound("Account not found.")
  return user
}

// A new photo must come from our Cloudinary upload; keeping the current one (e.g. a Google photo) is fine.
function checkImage(field: string, value: string | undefined, current: unknown) {
  if (!value || value === current) return
  const result = cloudinaryImage.safeParse(value)
  if (!result.success) throw ApiError.badRequest(result.error.issues[0]!.message, { [field]: result.error.issues[0]!.message })
}

profileRouter.get("/", async (req, res) => {
  res.json({ user: await loadProfile(new ObjectId(req.user!.id)) })
})

profileRouter.patch("/", async (req, res) => {
  const _id = new ObjectId(req.user!.id)
  const data = parse(profileSchema, req.body)
  const current = await loadProfile(_id)
  checkImage("image", data.image, current.image)

  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (data.name !== undefined) set.name = data.name
  if (data.image !== undefined) set.image = data.image || null
  if (data.phone !== undefined) set.phone = data.phone || null

  const users = await collection("user")
  await users.updateOne({ _id }, { $set: set })
  res.json({ message: "Profile updated.", user: await loadProfile(_id) })
})

profileRouter.patch("/business", verifyManager, async (req, res) => {
  const _id = new ObjectId(req.user!.id)
  const data = parse(businessSchema, req.body)
  const current = await loadProfile(_id)
  checkImage("businessImage", data.businessImage, current.businessImage)

  const users = await collection("user")
  await users.updateOne(
    { _id },
    { $set: { ...data, businessImage: data.businessImage || null, updatedAt: new Date() } }
  )
  res.json({ message: "Business details updated.", user: await loadProfile(_id) })
})
