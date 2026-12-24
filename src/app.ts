import express from "express"
import cors from "cors"
import { env } from "./config/env.js"
import { healthRouter } from "./routes/health.js"
import { authRouter } from "./routes/auth.js"
import { categoriesRouter } from "./routes/categories.js"
import { uploadsRouter } from "./routes/uploads.js"
import { packagesRouter } from "./routes/packages.js"
import { managerPackagesRouter } from "./routes/manager-packages.js"
import { adminPackagesRouter } from "./routes/admin-packages.js"
import { adminManagersRouter } from "./routes/admin-managers.js"
import { bookingsRouter } from "./routes/bookings.js"
import { managerBookingsRouter } from "./routes/manager-bookings.js"
import { managerEventsRouter } from "./routes/manager-events.js"
import { paymentsRouter } from "./routes/payments.js"
import { notificationsRouter } from "./routes/notifications.js"
import { reviewsRouter } from "./routes/reviews.js"
import { profileRouter } from "./routes/profile.js"
import { adminUsersRouter } from "./routes/admin-users.js"
import { adminBookingsRouter } from "./routes/admin-bookings.js"
import { statsRouter } from "./routes/stats.js"
import { assistantRouter } from "./routes/assistant.js"
import { errorHandler, notFound } from "./middleware/error-handler.js"

export const app = express()

app.disable("x-powered-by")
app.set("trust proxy", 1)

app.use(
  cors({
    origin(origin, callback) {
      // Requests without an Origin header (curl, server-to-server, Stripe webhooks) are allowed.
      if (!origin || env.clientUrls.includes(origin)) return callback(null, true)
      callback(null, false)
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
)
app.use(express.json({ limit: "1mb" }))

app.get("/", (_req, res) => {
  res.json({ message: "Caterly API is running." })
})
app.use("/api/health", healthRouter)
app.use("/api/auth", authRouter)
app.use("/api/categories", categoriesRouter)
app.use("/api/uploads", uploadsRouter)
app.use("/api/packages", packagesRouter)
app.use("/api/manager/packages", managerPackagesRouter)
app.use("/api/admin/packages", adminPackagesRouter)
app.use("/api/admin/managers", adminManagersRouter)
app.use("/api/admin/users", adminUsersRouter)
app.use("/api/admin/bookings", adminBookingsRouter)
app.use("/api/bookings", bookingsRouter)
app.use("/api/manager/bookings", managerBookingsRouter)
app.use("/api/manager/events", managerEventsRouter)
app.use("/api/payments", paymentsRouter)
app.use("/api/notifications", notificationsRouter)
app.use("/api/reviews", reviewsRouter)
app.use("/api/profile", profileRouter)
app.use("/api/stats", statsRouter)
app.use("/api/assistant", assistantRouter)

app.use(notFound)
app.use(errorHandler)

// Vercel loads src/app as the entry and serves this default export.
export default app
