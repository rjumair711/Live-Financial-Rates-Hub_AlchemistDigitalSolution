"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import type { Category, CategoryGroup, HistoryPoint, JobHealth, MarketRate, TickerItem } from "@/types/market"

const POLL_MS = 60_000

interface MarketDataValue {
  rates: MarketRate[]
  byId: Map<string, MarketRate>
  lastUpdated: string | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  inCategory: (c: Category) => MarketRate[]
}

const MarketDataContext = createContext<MarketDataValue | null>(null)

const flatten = (categories: Record<string, CategoryGroup>) =>
  Object.values(categories).flatMap((g) => [...g.international, ...g.pakistan])

export function MarketDataProvider({ initialRates, children }: { initialRates: MarketRate[]; children: React.ReactNode }) {
  const [rates, setRates] = useState<MarketRate[]>(initialRates)
  const [loading, setLoading] = useState(initialRates.length === 0)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/rates/all", { cache: "no-store" })
      if (!res.ok) throw new Error(`API ${res.status}`)
      const data = (await res.json()) as { categories: Record<string, CategoryGroup> }
      setRates(flatten(data.categories))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load rates")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!initialRates.length) refresh()
    const t = setInterval(refresh, POLL_MS)
    return () => clearInterval(t)
  }, [initialRates.length, refresh])

  const value = useMemo<MarketDataValue>(() => {
    const byId = new Map(rates.map((r) => [r.id, r]))
    const lastUpdated = rates.length ? new Date(Math.max(...rates.map((r) => Date.parse(r.updated_at)))).toISOString() : null
    return {
      rates,
      byId,
      lastUpdated,
      loading,
      error,
      refresh,
      inCategory: (c) => rates.filter((r) => r.category === c).sort((a, b) => a.sort_order - b.sort_order),
    }
  }, [rates, loading, error, refresh])

  return <MarketDataContext.Provider value={value}>{children}</MarketDataContext.Provider>
}

export function useMarket() {
  const ctx = useContext(MarketDataContext)
  if (!ctx) throw new Error("useMarket must be used inside <MarketDataProvider>")
  return ctx
}

export function useHistory(id: string | null, days: number) {
  const [points, setPoints] = useState<HistoryPoint[] | null>(null)
  useEffect(() => {
    if (!id) return
    let cancelled = false
    setPoints(null)
    fetch(`/api/rates/history/${encodeURIComponent(id)}?days=${days}`)
      .then((r) => (r.ok ? r.json() : { points: [] }))
      .then((d: { points: HistoryPoint[] }) => !cancelled && setPoints(d.points ?? []))
      .catch(() => !cancelled && setPoints([]))
    return () => {
      cancelled = true
    }
  }, [id, days])
  return points
}

export interface HealthPayload {
  status: "operational" | "operational_with_fallbacks" | "degraded" | "down"
  storage: "supabase" | "memory"
  checked_at: string
  summary: { total: number; healthy: number; fallback_active: number; failing: number }
  jobs: JobHealth[]
}

export function useHealth(poll = true) {
  const [health, setHealth] = useState<HealthPayload | null>(null)
  const load = useCallback(() => {
    fetch("/api/health/scrapers", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setHealth)
      .catch(() => setHealth(null))
  }, [])
  useEffect(() => {
    load()
    if (!poll) return
    const t = setInterval(load, 120_000)
    return () => clearInterval(t)
  }, [load, poll])
  return { health, reload: load }
}

export function useTicker(initial: TickerItem[] = []) {
  const [items, setItems] = useState<TickerItem[]>(initial)
  useEffect(() => {
    const load = () =>
      fetch("/api/ticker", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { items: TickerItem[] } | null) => d?.items?.length && setItems(d.items))
        .catch(() => undefined)
    if (!initial.length) load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [initial.length])
  return items
}
