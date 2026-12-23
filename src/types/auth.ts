export const ROLES = ["Customer", "Catering Manager", "Admin"] as const
export type Role = (typeof ROLES)[number]

export interface AuthUser {
  id: string
  name: string
  email: string
  image?: string | null
  role: Role
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}
