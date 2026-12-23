import { GoogleGenAI } from "@google/genai"

let client: GoogleGenAI | undefined

// Tried in order: lite models answer these short questions well and are rarely overloaded.
export const geminiModels = () =>
  [...new Set([process.env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"].filter(Boolean))] as string[]
export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY)

export function gemini() {
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set")
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  return client
}
