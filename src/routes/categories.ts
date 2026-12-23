import { Router } from "express"
import { z } from "zod"
import { collection } from "../config/db.js"
import { verifyAdmin, verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { slugify } from "../utils/slug.js"
import { cloudinaryImage, parse } from "../utils/validate.js"

export const categoriesRouter = Router()

export const CATEGORY_ICONS = ["heart", "briefcase", "cake", "trees", "users", "utensils", "star", "sparkles"] as const

const categorySchema = z.object({
  name: z.string({ error: "Enter a category name." }).trim().min(3, "Name must be at least 3 characters.").max(60),
  description: z
    .string({ error: "Enter a description." })
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(300, "Keep the description under 300 characters."),
  image: cloudinaryImage,
  icon: z.enum(CATEGORY_ICONS, { error: "Choose an icon." }),
})

// Public list, with how many visible packages each category has.
categoriesRouter.get("/", async (_req, res) => {
  const categories = await collection("categories")
  const items = await categories
    .aggregate([
      {
        $lookup: {
          from: "packages",
          let: { categoryId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$categoryId", "$$categoryId"] },
                isVisible: true,
                isArchived: { $ne: true },
                isAvailable: true,
                managerInactive: { $ne: true },
              },
            },
            { $count: "count" },
          ],
          as: "packageStats",
        },
      },
      {
        $addFields: {
          packageCount: { $ifNull: [{ $first: "$packageStats.count" }, 0] },
        },
      },
      { $project: { packageStats: 0 } },
      { $sort: { name: 1 } },
    ])
    .toArray()
  res.json({ categories: items })
})

categoriesRouter.get("/:idOrSlug", async (req, res) => {
  const categories = await collection("categories")
  const { idOrSlug } = req.params
  const category = await categories.findOne(
    /^[a-f0-9]{24}$/i.test(idOrSlug) ? { _id: toObjectId(idOrSlug) } : { slug: idOrSlug }
  )
  if (!category) throw ApiError.notFound("Category not found.")
  res.json({ category })
})

categoriesRouter.post("/", verifyToken, verifyAdmin, async (req, res) => {
  const data = parse(categorySchema, req.body)
  const categories = await collection("categories")
  const slug = slugify(data.name)
  if (await categories.findOne({ slug })) throw ApiError.conflict("A category with this name already exists.")

  const now = new Date()
  const doc = { ...data, slug, createdAt: now, updatedAt: now }
  const { insertedId } = await categories.insertOne(doc)
  res.status(201).json({ message: "Category created.", category: { _id: insertedId, ...doc } })
})

categoriesRouter.patch("/:id", verifyToken, verifyAdmin, async (req, res) => {
  const _id = toObjectId(req.params.id, "category id")
  const data = parse(categorySchema.partial(), req.body)
  if (Object.keys(data).length === 0) throw ApiError.badRequest("Nothing to update.")

  const categories = await collection("categories")
  const update: Record<string, unknown> = { ...data, updatedAt: new Date() }
  if (data.name) {
    const slug = slugify(data.name)
    if (await categories.findOne({ slug, _id: { $ne: _id } })) {
      throw ApiError.conflict("A category with this name already exists.")
    }
    update.slug = slug
  }

  const category = await categories.findOneAndUpdate({ _id }, { $set: update }, { returnDocument: "after" })
  if (!category) throw ApiError.notFound("Category not found.")
  res.json({ message: "Category updated.", category })
})

categoriesRouter.delete("/:id", verifyToken, verifyAdmin, async (req, res) => {
  const _id = toObjectId(req.params.id, "category id")
  const packages = await collection("packages")
  const inUse = await packages.countDocuments({ categoryId: _id })
  if (inUse > 0) {
    throw ApiError.conflict(
      `${inUse} package${inUse === 1 ? " uses" : "s use"} this category. Move them to another category first.`
    )
  }

  const categories = await collection("categories")
  const { deletedCount } = await categories.deleteOne({ _id })
  if (!deletedCount) throw ApiError.notFound("Category not found.")
  res.json({ message: "Category deleted." })
})
