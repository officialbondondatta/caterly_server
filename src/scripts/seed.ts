import { cloudinary, cloudinaryConfigured } from "../config/cloudinary.js"
import { closeDb, getDb } from "../config/db.js"
import { slugify } from "../utils/slug.js"

const unsplash = (id: string) => `https://images.unsplash.com/photo-${id}?w=1600&q=80&auto=format&fit=crop`

const categories = [
  {
    name: "Wedding Catering",
    icon: "heart",
    description: "Full-service menus for receptions and holud nights, from welcome drinks to dessert tables.",
    photo: "1519225421980-715cb0215aed",
  },
  {
    name: "Corporate Catering",
    icon: "briefcase",
    description: "Lunch boxes, conference buffets and evening dinners for teams of 20 to 2,000.",
    photo: "1511578314322-379afb476865",
  },
  {
    name: "Birthday Party Catering",
    icon: "cake",
    description: "Party platters, kids' menus and cakes for birthdays at home or at a venue.",
    photo: "1530103862676-de8c9debad1d",
  },
  {
    name: "Outdoor Event Catering",
    icon: "trees",
    description: "BBQ, live stations and buffet setups for rooftops, gardens and open-air venues.",
    photo: "1517457373958-b7bdd4587205",
  },
  {
    name: "Family Gathering Catering",
    icon: "users",
    description: "Home-style dishes in shareable portions for Eid, milad, aqiqah and family dinners.",
    photo: "1528605248644-14dd04022da1",
  },
]

async function uploadFromUrl(url: string, folder: string, publicId: string) {
  const result = await cloudinary.uploader.upload(url, {
    folder: `caterly/${folder}`,
    public_id: publicId,
    overwrite: true,
    resource_type: "image",
  })
  return result.secure_url
}

async function seedCategories() {
  const db = await getDb()
  const collection = db.collection("categories")
  for (const { photo, ...category } of categories) {
    const slug = slugify(category.name)
    const image = await uploadFromUrl(unsplash(photo), "categories", slug)
    const now = new Date()
    await collection.updateOne(
      { slug },
      { $set: { ...category, slug, image, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true }
    )
    console.log(`  category: ${category.name}`)
  }
}

async function main() {
  if (!cloudinaryConfigured) {
    throw new Error("Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env first.")
  }
  console.log("Seeding categories…")
  await seedCategories()
  console.log("Done.")
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(closeDb)
