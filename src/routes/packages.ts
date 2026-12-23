import { Router } from "express"
import { ObjectId, type Document } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { ApiError } from "../utils/api-error.js"
import { toObjectId } from "../utils/object-id.js"
import { escapeRegex } from "../utils/regex.js"
import { parse } from "../utils/validate.js"
import { cardProjection, listedFilter, publicPackageFilter, withCategory, withManager } from "../services/packages.js"

export const packagesRouter = Router()

const SORTS = {
  newest: { createdAt: -1 },
  price_asc: { pricePerPerson: 1, _id: 1 },
  price_desc: { pricePerPerson: -1, _id: 1 },
  popular: { bookingCount: -1, "rating.average": -1, _id: 1 },
} as const

const listQuery = z.object({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(9),
})

async function categoryIdFrom(value: string) {
  if (ObjectId.isValid(value) && /^[a-f0-9]{24}$/i.test(value)) return new ObjectId(value)
  const categories = await collection("categories")
  const found = await categories.findOne({ slug: value }, { projection: { _id: 1 } })
  return found?._id ?? null
}

// Search, filters, sorting and pagination all run in MongoDB, not on the client.
packagesRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query)
  if (q.minPrice !== undefined && q.maxPrice !== undefined && q.minPrice > q.maxPrice) {
    throw ApiError.badRequest("Minimum price cannot be higher than maximum price.")
  }

  const match: Document = { ...publicPackageFilter }
  if (q.search) match.name = { $regex: escapeRegex(q.search), $options: "i" }
  if (q.category) {
    const categoryId = await categoryIdFrom(q.category)
    if (!categoryId) {
      res.json({ packages: [], total: 0, page: 1, totalPages: 0, limit: q.limit })
      return
    }
    match.categoryId = categoryId
  }
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    match.pricePerPerson = {
      ...(q.minPrice !== undefined && { $gte: q.minPrice }),
      ...(q.maxPrice !== undefined && { $lte: q.maxPrice }),
    }
  }

  const packages = await collection("packages")
  const [result] = await packages
    .aggregate([
      { $match: match },
      {
        $facet: {
          items: [
            { $sort: SORTS[q.sort] },
            { $skip: (q.page - 1) * q.limit },
            { $limit: q.limit },
            ...withCategory,
            ...withManager,
            { $project: cardProjection },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray()

  const total = result?.total[0]?.count ?? 0
  res.json({
    packages: result?.items ?? [],
    total,
    page: q.page,
    limit: q.limit,
    totalPages: Math.ceil(total / q.limit),
  })
})

// Min and max price across public packages, for the price filter's bounds.
packagesRouter.get("/price-range", async (_req, res) => {
  const packages = await collection("packages")
  const [range] = await packages
    .aggregate([
      { $match: publicPackageFilter },
      { $group: { _id: null, min: { $min: "$pricePerPerson" }, max: { $max: "$pricePerPerson" } } },
    ])
    .toArray()
  res.json({ min: range?.min ?? 0, max: range?.max ?? 0 })
})

// Admin-picked packages first, then the most booked ones to fill the row.
packagesRouter.get("/featured", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 6, 12)
  const packages = await collection("packages")
  const items = await packages
    .aggregate([
      { $match: publicPackageFilter },
      { $sort: { isFeatured: -1, bookingCount: -1, "rating.average": -1, createdAt: -1 } },
      { $limit: limit },
      ...withCategory,
      ...withManager,
      { $project: cardProjection },
    ])
    .toArray()
  res.json({ packages: items })
})

packagesRouter.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "package id")
  const packages = await collection("packages")
  const [item] = await packages
    .aggregate([
      { $match: { _id, ...listedFilter } },
      ...withCategory,
      ...withManager,
      { $project: { categoryId: 0, isVisible: 0, isArchived: 0, managerInactive: 0 } },
    ])
    .toArray()
  if (!item) throw ApiError.notFound("This package is not available.")
  res.json({ package: item })
})
