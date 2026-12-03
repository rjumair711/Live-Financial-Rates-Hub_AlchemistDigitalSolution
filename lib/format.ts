// Client-safe formatting helpers (no server imports).
import type { MarketRate } from "@/types/market"

export const fmt = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)

export const usd = (n: number | null | undefined, digits = 2) => (n == null ? "—" : `$${fmt(n, digits)}`)
export const pkr = (n: number | null | undefined, digits?: number) =>
  n == null ? "—" : `Rs ${fmt(n, digits ?? (Math.abs(n) >= 10000 ? 0 : 2))}`

/** Whether a rate is quoted in USD (international metals and crypto). */
export const isUsdQuoted = (r: MarketRate) => r.market_scope === "international"

/** Headline numeric value of a rate in its natural quote currency. */
export function headlineValue(r: MarketRate): number | null {
  if (r.category === "currency") return r.sell_price
  if (isUsdQuoted(r)) return r.price_usd
  return r.price_pkr
}

export function displayValue(r: MarketRate): string {
  const v = headlineValue(r)
  if (r.category === "stock") return fmt(v, 2)
  if (isUsdQuoted(r)) return usd(v, v != null && v < 10 ? 4 : 2)
  return pkr(v)
}

export function changeUnit(r: MarketRate) {
  if (r.category === "stock") return "pts"
  return isUsdQuoted(r) ? "$" : "Rs"
}

export const unitLabel: Record<string, string> = {
  oz: "per troy oz",
  gram: "per gram",
  tola: "per tola",
  "10g": "per 10 grams",
  litre: "per litre",
  coin: "per coin",
  points: "index points",
  PKR: "PKR",
}

const PKT: Intl.DateTimeFormatOptions = { timeZone: "Asia/Karachi" }

export function pktTime(iso: string | null | undefined) {
  if (!iso) return "—"
  return new Date(iso).toLocaleTimeString("en-GB", { ...PKT, hour: "2-digit", minute: "2-digit" }) + " PKT"
}

export function pktDateTime(iso: string | null | undefined) {
  if (!iso) return "—"
  return new Date(iso).toLocaleString("en-GB", { ...PKT, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " PKT"
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "never"
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

/** PSX regular session: Mon–Fri 09:30–15:30 PKT. */
export function psxOpen(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { ...PKT, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  const day = get("weekday")
  const minutes = Number(get("hour")) * 60 + Number(get("minute"))
  return !["Sat", "Sun"].includes(day) && minutes >= 570 && minutes < 930
}
