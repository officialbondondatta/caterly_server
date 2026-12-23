import { betterAuth } from "better-auth"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { ObjectId, type Db } from "mongodb"
import { cloudinary, cloudinaryConfigured } from "../config/cloudinary.js"
import { closeDb, getDb } from "../config/db.js"
import { slugify } from "../utils/slug.js"
import { catererSeeds, categorySeeds, packageSeeds, unsplash } from "./seed-data.js"
import { demoCustomers, seedHistory } from "./seed-history.js"

// Demo accounts share one password. Override it with SEED_DEMO_PASSWORD.
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "CaterlyDemo#2026"

const uploaded = new Map<string, string>()

async function upload(photo: string, folder: string) {
  const key = `${folder}/${photo}`
  if (uploaded.has(key)) return uploaded.get(key)!
  const result = await cloudinary.uploader.upload(unsplash(photo), {
    folder: `caterly/${folder}`,
    public_id: photo,
    overwrite: true,
    resource_type: "image",
  })
  uploaded.set(key, result.secure_url)
  return result.secure_url
}

// Uses BetterAuth itself so passwords are hashed exactly like real sign-ups.
function seedAuth(db: Db) {
  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET || "seed-script-only-secret-value-0123456789",
    baseURL: process.env.BETTER_AUTH_URL,
    database: mongodbAdapter(db),
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    logger: { disabled: true },
  })
}

async function ensureUser(db: Db, name: string, email: string, password: string) {
  const users = db.collection("user")
  const existing = await users.findOne({ email })
  if (existing) return { id: existing._id as ObjectId, created: false }

  const { user } = await seedAuth(db).api.signUpEmail({ body: { name, email, password } })
  const id = new ObjectId(user.id)
  // Sign-up opens a session we don't need.
  await db.collection("session").deleteMany({ userId: id })
  return { id, created: true }
}

async function seedCategories(db: Db) {
  const ids = new Map<string, ObjectId>()
  for (const { photo, ...category } of categorySeeds) {
    const slug = slugify(category.name)
    const image = await upload(photo, "categories")
    const now = new Date()
    const result = await db.collection("categories").findOneAndUpdate(
      { slug },
      { $set: { ...category, slug, image, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true, returnDocument: "after" }
    )
    ids.set(slug, result!._id)
    console.log(`  category  ${category.name}`)
  }
  return ids
}

async function seedCaterers(db: Db) {
  const ids = new Map<string, ObjectId>()
  for (const { key, photo, name, email, ...profile } of catererSeeds) {
    const { id, created } = await ensureUser(db, name, email, DEMO_PASSWORD)
    await db.collection("user").updateOne(
      { _id: id },
      {
        $set: {
          ...profile,
          businessImage: await upload(photo, "businesses"),
          role: "Catering Manager",
          isActive: true,
          emailVerified: true,
          updatedAt: new Date(),
        },
      }
    )
    ids.set(key, id)
    console.log(`  caterer   ${email}${created ? " (new)" : ""}`)
  }
  return ids
}

async function seedPackages(db: Db, categories: Map<string, ObjectId>, caterers: Map<string, ObjectId>) {
  for (const { caterer, category, photo, menu, ...pkg } of packageSeeds) {
    const managerId = caterers.get(caterer)!
    const categoryId = categories.get(category)!
    const existing = await db.collection("packages").findOne({ managerId, name: pkg.name })

    const menuItems = []
    for (const [index, item] of menu.entries()) {
      const { photo: itemPhoto, ...rest } = item
      menuItems.push({
        _id: existing?.menuItems?.[index]?._id ?? new ObjectId(),
        ...rest,
        image: itemPhoto ? await upload(itemPhoto, "menu-items") : null,
      })
    }

    const now = new Date()
    await db.collection("packages").updateOne(
      { managerId, name: pkg.name },
      {
        $set: {
          ...pkg,
          categoryId,
          managerId,
          image: await upload(photo, "packages"),
          gallery: [],
          menuItems,
          isFeatured: pkg.isFeatured ?? false,
          bookingCount: pkg.bookingCount ?? 0,
          isAvailable: true,
          isVisible: true,
          isArchived: false,
          updatedAt: now,
        },
        $setOnInsert: { rating: { average: 0, count: 0 }, createdAt: now },
      },
      { upsert: true }
    )
    console.log(`  package   ${pkg.name}`)
  }
}

async function seedCustomers(db: Db) {
  const ids = new Map<string, ObjectId>()
  for (const { key, name, email, phone } of demoCustomers) {
    const { id, created } = await ensureUser(db, name, email, DEMO_PASSWORD)
    await db.collection("user").updateOne(
      { _id: id },
      { $set: { phone, role: "Customer", isActive: true, emailVerified: true, updatedAt: new Date() } }
    )
    ids.set(key, id)
    console.log(`  customer  ${email}${created ? " (new)" : ""}`)
  }
  return ids
}

async function seedAdmin(db: Db) {
  const email = process.env.SEED_ADMIN_EMAIL
  const password = process.env.SEED_ADMIN_PASSWORD
  if (!email || !password) {
    console.log("  admin     skipped (set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to create one)")
    return
  }
  const { id, created } = await ensureUser(db, "Caterly Admin", email, password)
  await db.collection("user").updateOne(
    { _id: id },
    { $set: { role: "Admin", isActive: true, emailVerified: true, updatedAt: new Date() } }
  )
  console.log(`  admin     ${email}${created ? " (new)" : " (role set to Admin)"}`)
}

async function main() {
  if (!cloudinaryConfigured) {
    throw new Error("Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env first.")
  }
  const db = await getDb()
  console.log(`Seeding database "${db.databaseName}"…`)
  const categories = await seedCategories(db)
  const caterers = await seedCaterers(db)
  await seedPackages(db, categories, caterers)
  const customers = await seedCustomers(db)
  // --fresh-history rebuilds demo bookings so their dates line up with today again.
  await seedHistory(db, customers, process.argv.includes("--fresh-history"))
  await seedAdmin(db)
  console.log(`\nDemo caterer and customer logins use the password: ${DEMO_PASSWORD}`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(closeDb)
