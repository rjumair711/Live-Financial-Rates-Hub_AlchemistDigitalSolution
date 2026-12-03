// Shared domain types used by the ETL engine, REST API and the portal UI.

export const CATEGORIES = ["gold", "silver", "currency", "petroleum", "crypto", "stock"] as const
export type Category = (typeof CATEGORIES)[number]

export type MarketScope = "international" | "pakistan_interbank" | "pakistan_open" | "sarafa" | "pakistan"

/** A row of the `latest_rates` table. */
export interface MarketRate {
  id: string
  category: Category
  market_scope: MarketScope
  symbol: string
  name: string
  purity_karat: number | null
  unit: string
  buy_price: number | null
  sell_price: number | null
  price_usd: number | null
  price_pkr: number | null
  change_value: number
  change_percent: number
  source_name: string
  is_fallback: boolean
  sort_order: number
  updated_at: string
}

/** What a fetcher produces, before change/timestamps are computed. */
export interface RateInput {
  id: string
  category: Category
  market_scope: MarketScope
  symbol: string
  name: string
  purity_karat?: number | null
  unit: string
  buy_price?: number | null
  sell_price?: number | null
  price_usd?: number | null
  price_pkr?: number | null
  sort_order: number
  /**
   * Optional authoritative reference value published by the source itself
   * (e.g. PSX previous close, previously notified fuel price). When set, the
   * change is computed against it instead of the DB snapshot.
   */
  reference_previous?: number | null
}

export interface HistoryPoint {
  t: string
  price_usd: number | null
  price_pkr: number | null
}

export type JobStatus = "success" | "fallback_used" | "failed"

export interface ScraperLog {
  job_name: string
  status: JobStatus
  records_updated: number
  source_used: string | null
  error_message: string | null
  execution_ms: number
  ran_at: string
}

export interface JobHealth {
  job_name: string
  category: Category
  label: string
  tier: "fast" | "daily"
  last_run_at: string | null
  last_status: JobStatus | "never_run"
  last_source: string | null
  last_error: string | null
  last_records: number
  last_execution_ms: number
  last_success_at: string | null
  fallback_active: boolean
  stale: boolean
  runs_24h: number
  failures_24h: number
}

export interface TickerItem {
  id: string
  label: string
  value: number
  currency: "USD" | "PKR" | "PTS"
  unit: string
  display: string
  change_value: number
  change_percent: number
  direction: "up" | "down" | "flat"
}

export interface CategoryGroup {
  category: Category
  last_updated: string | null
  international: MarketRate[]
  pakistan: MarketRate[]
}
