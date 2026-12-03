import type { Category, MarketRate, RateInput } from "@/types/market"

export interface EtlContext {
  /** latest_rates snapshot before this run (used for spike checks + formula inputs). */
  previous: Map<string, MarketRate>
  /** records produced earlier in this run (jobs run in dependency order). */
  current: Map<string, RateInput>
}

export interface Source {
  name: string
  fetch(ctx: EtlContext): Promise<RateInput[]>
}

export interface JobDefinition {
  name: string
  category: Category
  label: string
  /** fast = every 15 min (crypto/FX/intl metals/PSX); daily = Sarafa + fuel */
  tier: "fast" | "daily"
  expectedIds: string[]
  /** ordered: primary first, then secondary/tertiary fallbacks */
  sources: Source[]
  /** extra cross-checks (e.g. Sarafa vs international parity); throw to reject the source */
  crossCheck?(inputs: RateInput[], ctx: EtlContext): void
}

/** Value of a rate from this run if available, else from the previous snapshot. */
export function contextValue(ctx: EtlContext, id: string, field: "price_usd" | "price_pkr" | "sell_price" | "buy_price"): number | null {
  const cur = ctx.current.get(id)?.[field]
  if (typeof cur === "number" && cur > 0) return cur
  const prev = ctx.previous.get(id)?.[field]
  if (typeof prev === "number" && prev > 0) return prev
  return null
}
