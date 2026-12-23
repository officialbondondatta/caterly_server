import { Router } from "express"
import { z } from "zod"
import { cloudinary, cloudinaryConfigured, cloudinaryEnv } from "../config/cloudinary.js"
import { verifyToken } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"

export const uploadsRouter = Router()

const FOLDERS = ["packages", "menu-items", "categories", "avatars", "businesses"] as const

// Signs a direct browser-to-Cloudinary upload. The API secret never leaves the server.
uploadsRouter.get("/signature", verifyToken, (req, res) => {
  if (!cloudinaryConfigured) throw new ApiError(503, "Image uploads are not configured yet.")
  const { folder } = parse(z.object({ folder: z.enum(FOLDERS) }), req.query)
  if (folder === "categories" && req.user!.role !== "Admin") throw ApiError.forbidden()

  const timestamp = Math.round(Date.now() / 1000)
  const params = {
    timestamp,
    folder: `caterly/${folder}`,
    allowed_formats: "jpg,jpeg,png,webp,avif",
  }
  const signature = cloudinary.utils.api_sign_request(params, cloudinaryEnv.apiSecret!)

  res.json({
    ...params,
    signature,
    apiKey: cloudinaryEnv.apiKey,
    cloudName: cloudinaryEnv.cloudName,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudinaryEnv.cloudName}/image/upload`,
  })
})
