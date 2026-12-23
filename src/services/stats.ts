import type { Document } from "mongodb"

export const TIMEZONE = "Asia/Dhaka"

export function startOfToday() {
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  return today
}

// The first day of the month, `count - 1` months back, so a chart covers `count` months including this one.
export function monthsBack(count: number) {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1), 1))
}

export const monthKey = (field: string): Document => ({
  $dateToString: { format: "%Y-%m", date: field, timezone: TIMEZONE },
})

// Fills months without data with zeros so charts show a continuous axis.
export function fillMonths<T extends Record<string, number>>(rows: Document[], count: number, empty: T) {
  const byMonth = new Map(rows.map((row) => [row._id as string, row]))
  const start = monthsBack(count)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))
    const month = date.toISOString().slice(0, 7)
    const { _id, ...values } = byMonth.get(month) ?? {}
    return {
      month,
      label: date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      ...empty,
      ...values,
    }
  })
}

export function countsBy(rows: Document[], keys: readonly string[]) {
  const counts = Object.fromEntries(keys.map((key) => [key, 0]))
  for (const row of rows) if (row._id in counts) counts[row._id] = row.count
  return counts
}

export const round1 = (value: number | undefined | null) => (value ? Math.round(value * 10) / 10 : 0)
