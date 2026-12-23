import { Router } from "express"
import { getDb } from "../config/db.js"

export const healthRouter = Router()

healthRouter.get("/", async (_req, res) => {
  let database = "ok"
  try {
    await (await getDb()).command({ ping: 1 })
  } catch {
    database = "unreachable"
  }
  res.status(database === "ok" ? 200 : 503).json({
    status: database === "ok" ? "ok" : "degraded",
    database,
    time: new Date().toISOString(),
  })
})
