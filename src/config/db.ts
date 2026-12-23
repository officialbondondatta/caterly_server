import { MongoClient, type Db } from "mongodb"
import { env } from "./env.js"
import { ensureIndexes } from "./indexes.js"

// Cached on globalThis so warm serverless invocations reuse one connection pool.
const globalForMongo = globalThis as unknown as {
  mongoClient?: Promise<MongoClient>
  indexesReady?: Promise<void>
}

function connect() {
  if (!globalForMongo.mongoClient) {
    const client = new MongoClient(env.mongoUri, { maxPoolSize: 10 })
    globalForMongo.mongoClient = client.connect().catch((error) => {
      globalForMongo.mongoClient = undefined
      throw error
    })
  }
  return globalForMongo.mongoClient
}

export async function getDb(): Promise<Db> {
  const client = await connect()
  const db = client.db(env.mongoDb)
  globalForMongo.indexesReady ??= ensureIndexes(db).catch((error) => {
    globalForMongo.indexesReady = undefined
    console.error("Index setup failed", error)
  })
  return db
}

export async function collection(name: CollectionName) {
  return (await getDb()).collection(name)
}

// "user" is owned by BetterAuth in the Next.js app; this server reads and updates it.
export type CollectionName =
  | "user"
  | "session"
  | "categories"
  | "packages"
  | "bookings"
  | "payments"
  | "notifications"
  | "reviews"

export async function closeDb() {
  if (globalForMongo.mongoClient) {
    await globalForMongo.indexesReady
    await (await globalForMongo.mongoClient).close()
    globalForMongo.mongoClient = undefined
    globalForMongo.indexesReady = undefined
  }
}
