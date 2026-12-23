import type { Db } from "mongodb"

// createIndex is a no-op when the index already exists, so this is safe on every cold start.
export async function ensureIndexes(db: Db) {
  await db.collection("categories").createIndex({ slug: 1 }, { unique: true })
}
