import { ThinkingLevel } from "@google/genai"
import { Router, type Request } from "express"
import { ObjectId } from "mongodb"
import { z } from "zod"
import { collection } from "../config/db.js"
import { gemini, geminiConfigured, geminiModels } from "../config/gemini.js"
import { optionalAuth } from "../middleware/auth.js"
import { ApiError } from "../utils/api-error.js"
import { parse } from "../utils/validate.js"
import { cardProjection, withCategory, withManager } from "../services/packages.js"
import { budgetCheck, catalogContext, customerContext, readGuestsAndBudget, systemPrompt } from "../services/assistant.js"

export const assistantRouter = Router()

const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1, "Type a message.").max(1000, "Keep messages under 1000 characters."),
      }),
      { error: "Type a message." }
    )
    .min(1, "Type a message.")
    .refine((list) => list.at(-1)?.role === "user", "The last message must be from you."),
})

const replySchema = {
  type: "object",
  properties: {
    reply: { type: "string" },
    packageIds: { type: "array", items: { type: "string" } },
  },
  required: ["reply", "packageIds"],
}

// Small per-visitor limit so one tab can't use up the Gemini quota.
const WINDOW_MS = 60 * 1000
const LIMIT = 12
const hits = new Map<string, number[]>()

function rateLimit(req: Request) {
  const key = req.user?.id ?? req.ip ?? "unknown"
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (recent.length >= LIMIT) throw new ApiError(429, "You're sending messages quickly. Wait a minute and try again.")
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) hits.clear()
}

assistantRouter.post("/chat", optionalAuth, async (req, res) => {
  const { messages } = parse(chatSchema, req.body)
  if (!geminiConfigured()) throw new ApiError(503, "The assistant is not available right now.")
  rateLimit(req)

  const catalog = await catalogContext()
  const customer =
    req.user?.role === "Customer"
      ? { name: req.user.name, bookings: await customerContext(new ObjectId(req.user.id)) }
      : undefined

  const { guests, budget } = readGuestsAndBudget(messages.filter((m) => m.role === "user").map((m) => m.content))
  const priceCheck = budgetCheck(catalog.rows, guests, budget)

  // Only the last 12 turns are sent, which keeps requests small.
  const contents = messages.slice(-12).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }))

  const ask = (model: string) =>
    gemini().models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: systemPrompt(catalog.text, customer, priceCheck),
        temperature: 0.4,
        maxOutputTokens: 1024,
        responseMimeType: "application/json",
        responseJsonSchema: replySchema,
        // Fail fast and move on to the next model instead of the SDK's long retry loop.
        // Short answers from a list don't need long reasoning, and it keeps replies fast.
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        httpOptions: { timeout: 15_000, retryOptions: { attempts: 1 } },
      },
    })

  let reply = ""
  let packageIds: string[] = []
  let lastStatus: number | undefined
  const started = Date.now()
  for (const model of geminiModels()) {
    if (Date.now() - started > 30_000) break
    try {
      const response = await ask(model)
      const parsed = JSON.parse(response.text ?? "{}") as { reply?: string; packageIds?: string[] }
      reply = parsed.reply?.trim() ?? ""
      packageIds = (parsed.packageIds ?? []).filter((id) => catalog.ids.has(id)).slice(0, 3)
      if (reply) break
    } catch (error) {
      lastStatus = (error as { status?: number }).status
      console.error(`Assistant (${model}) failed:`, lastStatus ?? "", (error as Error).message?.slice(0, 160))
      // A bad key or request fails the same way on every model; anything else tries the next one.
      if (lastStatus && [400, 401, 403].includes(lastStatus)) break
    }
  }
  if (!reply) {
    if (lastStatus === 429) throw new ApiError(503, "The assistant is busy. Try again in a minute.")
    throw new ApiError(502, "The assistant could not answer right now. Try again.")
  }

  // Cards for the packages mentioned, so the chat can link straight to them.
  const packages = packageIds.length
    ? await (await collection("packages"))
        .aggregate([
          { $match: { _id: { $in: packageIds.map((id) => new ObjectId(id)) } } },
          ...withCategory,
          ...withManager,
          { $project: cardProjection },
        ])
        .toArray()
    : []
  const ordered = packageIds.map((id) => packages.find((p) => String(p._id) === id)).filter(Boolean)

  res.json({ reply, packages: ordered })
})
