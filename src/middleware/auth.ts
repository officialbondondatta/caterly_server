import type { Request, RequestHandler } from "express"
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose"
import { ObjectId } from "mongodb"
import { env } from "../config/env.js"
import { collection } from "../config/db.js"
import { ApiError } from "../utils/api-error.js"
import { ROLES, type AuthUser, type Role } from "../types/auth.js"

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

function getJwks() {
  // jose caches the key set and refetches when it sees an unknown key id.
  jwks ??= createRemoteJWKSet(new URL(`${env.authUrl}/api/auth/jwks`))
  return jwks
}

function bearerToken(req: Request) {
  const header = req.headers.authorization
  if (!header?.startsWith("Bearer ")) return null
  return header.slice(7).trim() || null
}

async function verify(token: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: env.authUrl,
      audience: env.authUrl,
    })
    return payload
  } catch {
    throw ApiError.unauthorized("Your session has expired. Please log in again.")
  }
}

// The token proves identity; role and active status are read fresh from the database.
async function loadUser(payload: JWTPayload): Promise<AuthUser> {
  const id = String(payload.id ?? payload.sub ?? "")
  if (!ObjectId.isValid(id)) throw ApiError.unauthorized()

  const users = await collection("user")
  const user = await users.findOne(
    { _id: new ObjectId(id) },
    { projection: { name: 1, email: 1, image: 1, role: 1, isActive: 1 } }
  )
  if (!user) throw ApiError.unauthorized("Account not found. Please log in again.")
  if (user.isActive === false) {
    throw ApiError.forbidden("This account has been deactivated. Contact support.")
  }

  const role = ROLES.includes(user.role) ? (user.role as Role) : "Customer"
  return { id, name: user.name, email: user.email, image: user.image, role }
}

export const verifyToken: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req)
  if (!token) throw ApiError.unauthorized()
  req.user = await loadUser(await verify(token))
  next()
}

// Attaches req.user when a valid token is sent, but lets anonymous requests through.
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req)
  if (token) {
    try {
      req.user = await loadUser(await verify(token))
    } catch {
      req.user = undefined
    }
  }
  next()
}

export function verifyRole(...allowed: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw ApiError.unauthorized()
    if (!allowed.includes(req.user.role)) throw ApiError.forbidden()
    next()
  }
}

export const verifyAdmin = verifyRole("Admin")
export const verifyManager = verifyRole("Catering Manager")
export const verifyCustomer = verifyRole("Customer")
