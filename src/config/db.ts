import { MongoClient, type Db } from "mongodb"
import { env } from "./env.js"

// Cached on globalThis so warm serverless invocations reuse one connection pool.
const globalForMongo = globalThis as unknown as { mongoClient?: Promise<MongoClient> }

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
  return client.db(env.mongoDb)
}

export async function collection(name: CollectionName) {
  return (await getDb()).collection(name)
}

// "user" is owned by BetterAuth in the Next.js app; this server reads and updates it.
export type CollectionName =
  | "user"
  | "categories"
  | "packages"
  | "bookings"
  | "payments"
  | "notifications"
  | "reviews"
