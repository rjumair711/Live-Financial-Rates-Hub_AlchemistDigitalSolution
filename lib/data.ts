// Read-side service used by API route handlers and server components.
import { getRepository } from "@/lib/db/repository"
import { ALL_JOBS } from "@/lib/etl/jobs"
import { runSync } from "@/lib/etl/sync"
import { CATEGORIES, type Category, type CategoryGroup, type JobHealth, type MarketRate, type TickerItem } from "@/types/market"

const MEMORY_TTL_MS = 10 * 60_000

/** In memory mode (no Supabase configured) lazily populate/refresh by running the pipeline. */
async function ensureFresh(rates: MarketRate[]): Promise<MarketRate[]> {
  const repo = getRepository()
  if (repo.kind !== "memory") return rates
  const newest = Math.max(0, ...rates.map((r) => Date.parse(r.updated_at)))
  if (rates.length && Date.now() - newest < MEMORY_TTL_MS) return rates
  await runSync("all")
  return repo.getLatest()
}

export async function getLatestRates(): Promise<MarketRate[]> {
  const repo = getRepository()
  return ensureFresh(await repo.getLatest())
}

const CATEGORY_ALIASES: Record<string, Category> = {
  gold: "gold",
  silver: "silver",
  currency: "currency",
  currencies: "currency",
  forex: "currency",
  fx: "currency",
  petroleum: "petroleum",
  fuel: "petroleum",
  petrol: "petroleum",
  crypto: "crypto",
  cryptocurrency: "crypto",
  stock: "stock",
  stocks: "stock",
  psx: "stock",
  "kse-100": "stock",
}

export function resolveCategory(input: string): Category | null {
  return CATEGORY_ALIASES[input.toLowerCase()] ?? null
}

const latestOf = (rates: MarketRate[]) =>
  rates.length ? new Date(Math.max(...rates.map((r) => Date.parse(r.updated_at)))).toISOString() : null

export function groupCategory(category: Category, rates: MarketRate[]): CategoryGroup {
  const inCat = rates.filter((r) => r.category === category).sort((a, b) => a.sort_order - b.sort_order)
  return {
    category,
    last_updated: latestOf(inCat),
    international: inCat.filter((r) => r.market_scope === "international"),
    pakistan: inCat.filter((r) => r.market_scope !== "international"),
  }
}

export async function getAllGrouped() {
  const rates = await getLatestRates()
  return {
    last_updated: latestOf(rates),
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, groupCategory(c, rates)])) as Record<Category, CategoryGroup>,
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** Resolve a history lookup key: exact id ("gold-24k-tola"), or a symbol ("XAU-USD", "usdpkr", "btc"). */
export function resolveRate(rates: MarketRate[], key: string): MarketRate | null {
  const k = key.toLowerCase()
  const byId = rates.find((r) => r.id === k)
  if (byId) return byId
  const n = norm(key)
  const candidates = rates.filter((r) => norm(r.symbol) === n || norm(r.id) === n)
  if (candidates.length) return candidates.sort((a, b) => a.sort_order - b.sort_order)[0]
  // convenience aliases
  const aliases: Record<string, string> = { gold: "gold-intl-oz", xau: "gold-intl-oz", silver: "silver-intl-oz", xag: "silver-intl-oz", usdpkr: "usd-pkr-interbank", usd: "usd-pkr-interbank", kse100: "kse100", petrol: "petrol-super" }
  return rates.find((r) => r.id === aliases[n]) ?? null
}

export async function getHistory(key: string, days: number) {
  const rates = await getLatestRates()
  const rate = resolveRate(rates, key)
  if (!rate) return null
  const points = await getRepository().getHistory(rate.id, days)
  return {
    rate: { id: rate.id, symbol: rate.symbol, name: rate.name, unit: rate.unit, category: rate.category, market_scope: rate.market_scope },
    days,
    points,
  }
}

// ------------------------------------------------------------------ ticker
const TICKER: { id: string; label: string; currency: TickerItem["currency"]; unit: string }[] = [
  { id: "gold-intl-oz", label: "Gold $/oz", currency: "USD", unit: "oz" },
  { id: "gold-24k-tola", label: "Gold 24K/Tola", currency: "PKR", unit: "tola" },
  { id: "usd-pkr-interbank", label: "USD/PKR", currency: "PKR", unit: "" },
  { id: "usd-pkr-open", label: "USD/PKR Open", currency: "PKR", unit: "" },
  { id: "petrol-super", label: "Petrol", currency: "PKR", unit: "litre" },
  { id: "btc", label: "BTC", currency: "USD", unit: "" },
  { id: "eth", label: "ETH", currency: "USD", unit: "" },
  { id: "kse100", label: "KSE-100", currency: "PTS", unit: "pts" },
  { id: "silver-intl-oz", label: "Silver $/oz", currency: "USD", unit: "oz" },
  { id: "eur-pkr-interbank", label: "EUR/PKR", currency: "PKR", unit: "" },
  { id: "sar-pkr-open", label: "SAR/PKR", currency: "PKR", unit: "" },
]

function formatTicker(value: number, currency: TickerItem["currency"]) {
  const digits = value >= 10000 ? 0 : 2
  const n = value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return currency === "USD" ? `$${n}` : currency === "PKR" ? `Rs ${n}` : n
}

export async function getTicker() {
  const rates = await getLatestRates()
  const byId = new Map(rates.map((r) => [r.id, r]))
  const items: TickerItem[] = []
  for (const t of TICKER) {
    const r = byId.get(t.id)
    if (!r) continue
    const value = t.currency === "USD" ? r.price_usd : r.id.includes("-pkr-") ? r.sell_price : r.price_pkr
    if (value == null) continue
    items.push({
      id: r.id,
      label: t.label,
      value,
      currency: t.currency,
      unit: t.unit,
      display: formatTicker(value, t.currency),
      change_value: r.change_value,
      change_percent: r.change_percent,
      direction: r.change_percent > 0 ? "up" : r.change_percent < 0 ? "down" : "flat",
    })
  }
  return { updated_at: latestOf(rates), items }
}

// ------------------------------------------------------------------ health
export async function getHealth() {
  const repo = getRepository()
  if (repo.kind === "memory") await getLatestRates()
  const rows = new Map((await repo.getJobHealthRows()).map((r) => [r.job_name, r]))
  const now = Date.now()
  const jobs: JobHealth[] = ALL_JOBS.map((job) => {
    const r = rows.get(job.name)
    const maxAgeMs = job.tier === "fast" ? 2 * 3600_000 : 36 * 3600_000
    const lastSuccess = r?.last_success_at ? Date.parse(r.last_success_at) : null
    return {
      job_name: job.name,
      category: job.category,
      label: job.label,
      tier: job.tier,
      last_run_at: r?.last_run_at ?? null,
      last_status: r?.last_status ?? "never_run",
      last_source: r?.last_source ?? null,
      last_error: r?.last_error ?? null,
      last_records: r?.last_records ?? 0,
      last_execution_ms: r?.last_execution_ms ?? 0,
      last_success_at: r?.last_success_at ?? null,
      fallback_active: r?.last_status === "fallback_used",
      stale: lastSuccess == null || now - lastSuccess > maxAgeMs,
      runs_24h: r?.runs_24h ?? 0,
      failures_24h: r?.failures_24h ?? 0,
    }
  })
  const failing = jobs.filter((j) => j.last_status === "failed" || j.stale).length
  const fallback = jobs.filter((j) => j.fallback_active).length
  return {
    status: failing ? (failing === jobs.length ? "down" : "degraded") : fallback ? "operational_with_fallbacks" : "operational",
    storage: repo.kind,
    checked_at: new Date().toISOString(),
    summary: { total: jobs.length, healthy: jobs.length - failing, fallback_active: fallback, failing },
    jobs,
  }
}
