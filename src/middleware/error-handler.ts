import type { ErrorRequestHandler, RequestHandler } from "express"
import { MongoServerError } from "mongodb"
import { ApiError } from "../utils/api-error.js"
import { env } from "../config/env.js"

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` })
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ApiError) {
    res.status(error.status).json({ message: error.message, errors: error.errors })
    return
  }

  // Malformed JSON body from express.json()
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ message: "Request body is not valid JSON." })
    return
  }

  if (error instanceof MongoServerError && error.code === 11000) {
    res.status(409).json({ message: "A record with these details already exists." })
    return
  }

  console.error(error)
  res.status(500).json({
    message: "Something went wrong on our side. Please try again.",
    ...(env.isProduction ? {} : { detail: String(error?.message ?? error) }),
  })
}
