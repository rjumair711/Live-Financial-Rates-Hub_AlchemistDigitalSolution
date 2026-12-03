import { MAX_SPIKE_RATIO } from "@/lib/config"
import type { MarketRate, RateInput } from "@/types/market"

/** The value a rate is judged/charted by: PKR price, else sell price, else USD price. */
export function primaryValue(r: Pick<RateInput, "price_pkr" | "sell_price" | "price_usd">): number | null {
  return r.price_pkr ?? r.sell_price ?? r.price_usd ?? null
}

export function isValidNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0
}

/**
 * Strict sanity rules for one fetched record:
 *  - every populated price field must be a finite number > 0 (rejects 0 / null primary / negative / NaN)
 *  - buy must not exceed sell
 *  - the primary value must not move more than MAX_SPIKE_RATIO vs the previous DB snapshot
 * Returns an error message, or null when valid.
 */
export function validateRate(input: RateInput, previous?: MarketRate): string | null {
  const fields = ["buy_price", "sell_price", "price_usd", "price_pkr"] as const
  for (const f of fields) {
    const v = input[f]
    if (v === undefined || v === null) continue
    if (!isValidNumber(v)) return `${input.id}: ${f} is not a positive number (${v})`
  }
  const value = primaryValue(input)
  if (!isValidNumber(value)) return `${input.id}: missing primary price`
  if (input.buy_price != null && input.sell_price != null && input.buy_price > input.sell_price * 1.0001) {
    return `${input.id}: buy (${input.buy_price}) exceeds sell (${input.sell_price})`
  }
  if (previous) {
    const prev = primaryValue(previous)
    if (isValidNumber(prev)) {
      const ratio = Math.abs(value - prev) / prev
      if (ratio > MAX_SPIKE_RATIO) {
        return `${input.id}: abnormal spike ${(ratio * 100).toFixed(1)}% (${prev} → ${value})`
      }
    }
  }
  return null
}

/** Validate a whole source result. Throws with all problems so the runner can fall back to the next source. */
export function assertValid(inputs: RateInput[], previous: Map<string, MarketRate>, expectedIds?: string[]) {
  if (!inputs.length) throw new Error("source returned no records")
  if (expectedIds) {
    const got = new Set(inputs.map((i) => i.id))
    const missing = expectedIds.filter((id) => !got.has(id))
    if (missing.length) throw new Error(`missing records: ${missing.join(", ")}`)
  }
  const errors = inputs.map((i) => validateRate(i, previous.get(i.id))).filter(Boolean)
  if (errors.length) throw new Error(errors.join("; "))
}

/** Change vs a reference value (24h-ago history point, source-published previous, or previous snapshot). */
export function computeChange(current: number, reference: number | null | undefined) {
  if (!isValidNumber(reference)) return { change_value: 0, change_percent: 0 }
  const change_value = current - reference
  return {
    change_value: Math.round(change_value * 1e6) / 1e6,
    change_percent: Math.round((change_value / reference) * 100 * 1e4) / 1e4,
  }
}
