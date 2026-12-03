// Server-side only: uses the Supabase service-role key. Never import from client components.
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { HistoryPoint, MarketRate, ScraperLog } from "@/types/market"

/**
 * Persistence abstraction. Production uses Supabase (PostgreSQL); when Supabase
 * env vars are absent (e.g. first local run) an in-memory store keeps the app usable.
 */
export interface Repository {
  kind: "supabase" | "memory"
  getLatest(): Promise<MarketRate[]>
  upsertLatest(rows: MarketRate[]): Promise<void>
  insertHistory(rows: { rate_id: string; price_usd: number | null; price_pkr: number | null; recorded_at: string }[]): Promise<void>
  /** Per rate: the newest point at least 24h old, else the oldest point available (≤7 days). */
  getReference24h(): Promise<Map<string, { price_usd: number | null; price_pkr: number | null; recorded_at: string }>>
  getHistory(rateId: string, days: number): Promise<HistoryPoint[]>
  insertLogs(rows: ScraperLog[]): Promise<void>
  getJobHealthRows(): Promise<RawJobHealth[]>
  prune(): Promise<void>
}

export interface RawJobHealth {
  job_name: string
  last_run_at: string
  last_status: ScraperLog["status"]
  last_source: string | null
  last_error: string | null
  last_records: number
  last_execution_ms: number
  last_success_at: string | null
  runs_24h: number
  failures_24h: number
}

/** Supabase errors from network failures carry the real cause (DNS, TLS, invalid URL) in `details`. */
const describe = (e: { message: string; details?: string | null; hint?: string | null }) =>
  [e.message, e.details, e.hint].filter(Boolean).join(" — ").slice(0, 500)

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

function normalizeRate(r: Record<string, unknown>): MarketRate {
  return {
    ...(r as unknown as MarketRate),
    purity_karat: num(r.purity_karat),
    buy_price: num(r.buy_price),
    sell_price: num(r.sell_price),
    price_usd: num(r.price_usd),
    price_pkr: num(r.price_pkr),
    change_value: Number(r.change_value ?? 0),
    change_percent: Number(r.change_percent ?? 0),
    sort_order: Number(r.sort_order ?? 0),
  }
}

/** History bucket size so charts stay ~150–200 points regardless of range. */
export function bucketMinutesFor(days: number) {
  if (days <= 1) return 15
  if (days <= 7) return 60
  if (days <= 30) return 240
  return 720
}

// ---------------------------------------------------------------------------
// Supabase implementation
// ---------------------------------------------------------------------------
class SupabaseRepository implements Repository {
  kind = "supabase" as const
  constructor(private db: SupabaseClient) {}

  async getLatest() {
    const { data, error } = await this.db.from("latest_rates").select("*").order("category").order("sort_order")
    if (error) throw new Error(`latest_rates read failed: ${describe(error)}`)
    return (data ?? []).map(normalizeRate)
  }

  async upsertLatest(rows: MarketRate[]) {
    if (!rows.length) return
    const { error } = await this.db.from("latest_rates").upsert(rows, { onConflict: "id" })
    if (error) throw new Error(`latest_rates upsert failed: ${describe(error)}`)
  }

  async insertHistory(rows: { rate_id: string; price_usd: number | null; price_pkr: number | null; recorded_at: string }[]) {
    if (!rows.length) return
    const { error } = await this.db.from("rate_history").insert(rows)
    if (error) throw new Error(`rate_history insert failed: ${describe(error)}`)
  }

  async getReference24h() {
    const { data, error } = await this.db.rpc("rate_reference_24h")
    if (error) throw new Error(`rate_reference_24h failed: ${describe(error)}`)
    const map = new Map<string, { price_usd: number | null; price_pkr: number | null; recorded_at: string }>()
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      map.set(String(r.rate_id), { price_usd: num(r.price_usd), price_pkr: num(r.price_pkr), recorded_at: String(r.recorded_at) })
    }
    return map
  }

  async getHistory(rateId: string, days: number) {
    const { data, error } = await this.db.rpc("rate_history_bucketed", {
      p_rate_id: rateId,
      p_days: days,
      p_bucket_minutes: bucketMinutesFor(days),
    })
    if (error) throw new Error(`rate_history_bucketed failed: ${describe(error)}`)
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      t: new Date(String(r.bucket)).toISOString(),
      price_usd: num(r.price_usd),
      price_pkr: num(r.price_pkr),
    }))
  }

  async insertLogs(rows: ScraperLog[]) {
    if (!rows.length) return
    const { error } = await this.db.from("scraper_logs").insert(rows)
    if (error) throw new Error(`scraper_logs insert failed: ${describe(error)}`)
  }

  async getJobHealthRows() {
    const { data, error } = await this.db.rpc("scraper_health")
    if (error) throw new Error(`scraper_health failed: ${describe(error)}`)
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      job_name: String(r.job_name),
      last_run_at: String(r.last_run_at),
      last_status: r.last_status as ScraperLog["status"],
      last_source: (r.last_source as string) ?? null,
      last_error: (r.last_error as string) ?? null,
      last_records: Number(r.last_records ?? 0),
      last_execution_ms: Number(r.last_execution_ms ?? 0),
      last_success_at: (r.last_success_at as string) ?? null,
      runs_24h: Number(r.runs_24h ?? 0),
      failures_24h: Number(r.failures_24h ?? 0),
    }))
  }

  async prune() {
    await this.db.rpc("prune_old_history", { keep_days: 120 })
  }
}

// ---------------------------------------------------------------------------
// In-memory implementation (dev fallback, process-local)
// ---------------------------------------------------------------------------
class MemoryRepository implements Repository {
  kind = "memory" as const
  private latest = new Map<string, MarketRate>()
  private history: { rate_id: string; price_usd: number | null; price_pkr: number | null; recorded_at: string }[] = []
  private logs: ScraperLog[] = []

  async getLatest() {
    return [...this.latest.values()].sort((a, b) => a.category.localeCompare(b.category) || a.sort_order - b.sort_order)
  }
  async upsertLatest(rows: MarketRate[]) {
    rows.forEach((r) => this.latest.set(r.id, r))
  }
  async insertHistory(rows: typeof this.history) {
    this.history.push(...rows)
  }
  async getReference24h() {
    const cutoff = Date.now() - 24 * 3600_000
    const map = new Map<string, { price_usd: number | null; price_pkr: number | null; recorded_at: string }>()
    const byId = new Map<string, typeof this.history>()
    for (const h of this.history) byId.set(h.rate_id, [...(byId.get(h.rate_id) ?? []), h])
    for (const [id, points] of byId) {
      const old = points.filter((p) => Date.parse(p.recorded_at) <= cutoff)
      map.set(id, old.length ? old[old.length - 1] : points[0])
    }
    return map
  }
  async getHistory(rateId: string, days: number) {
    const since = Date.now() - days * 86400_000
    return this.history
      .filter((h) => h.rate_id === rateId && Date.parse(h.recorded_at) >= since)
      .map((h) => ({ t: h.recorded_at, price_usd: h.price_usd, price_pkr: h.price_pkr }))
  }
  async insertLogs(rows: ScraperLog[]) {
    this.logs.push(...rows)
  }
  async getJobHealthRows() {
    const jobs = [...new Set(this.logs.map((l) => l.job_name))]
    const dayAgo = Date.now() - 86400_000
    return jobs.map((job) => {
      const logs = this.logs.filter((l) => l.job_name === job)
      const last = logs[logs.length - 1]
      const ok = logs.filter((l) => l.status !== "failed")
      const recent = logs.filter((l) => Date.parse(l.ran_at) > dayAgo)
      return {
        job_name: job,
        last_run_at: last.ran_at,
        last_status: last.status,
        last_source: last.source_used,
        last_error: last.error_message,
        last_records: last.records_updated,
        last_execution_ms: last.execution_ms,
        last_success_at: ok.length ? ok[ok.length - 1].ran_at : null,
        runs_24h: recent.length,
        failures_24h: recent.filter((l) => l.status === "failed").length,
      }
    })
  }
  async prune() {}
}

// ---------------------------------------------------------------------------
export function isSupabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
}

const globalForRepo = globalThis as unknown as { __ratesRepo?: Repository }

export function getRepository(): Repository {
  if (globalForRepo.__ratesRepo) return globalForRepo.__ratesRepo
  const repo: Repository = isSupabaseConfigured()
    ? new SupabaseRepository(
        createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
        }),
      )
    : new MemoryRepository()
  globalForRepo.__ratesRepo = repo
  return repo
}
