import { Router } from "express"
import { verifyToken } from "../middleware/auth.js"

export const authRouter = Router()

// Lets the client confirm the API accepts its token and see the role the server enforces.
authRouter.get("/me", verifyToken, (req, res) => {
  res.json({ user: req.user })
})
