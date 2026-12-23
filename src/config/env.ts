import "dotenv/config"

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable: ${name}`)
  return value
}

export const env = {
  port: Number(process.env.PORT ?? 5000),
  isProduction: process.env.NODE_ENV === "production",
  clientUrls: (process.env.CLIENT_URL ?? "http://localhost:3000")
    .split(",")
    .map((url) => url.trim().replace(/\/$/, ""))
    .filter(Boolean),
  get mongoUri() {
    return required("MONGODB_URI")
  },
  mongoDb: process.env.MONGODB_DB ?? "caterly",
}
