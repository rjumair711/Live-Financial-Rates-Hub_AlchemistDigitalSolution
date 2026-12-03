import * as cheerio from "cheerio"
import { USER_AGENT } from "@/lib/config"

const DEFAULT_TIMEOUT_MS = 12_000

async function request(url: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`)
  return res
}

export async function getJson<T = unknown>(url: string, timeoutMs?: number): Promise<T> {
  const res = await request(url, { headers: { Accept: "application/json" } }, timeoutMs)
  return (await res.json()) as T
}

export async function getHtml(url: string, timeoutMs?: number): Promise<cheerio.CheerioAPI> {
  const res = await request(url, { headers: { Accept: "text/html,application/xhtml+xml" } }, timeoutMs)
  return cheerio.load(await res.text())
}

/** Whole-page visible text, whitespace-collapsed (scripts/styles removed). Robust against markup changes. */
export function pageText($: cheerio.CheerioAPI): string {
  $("script, style, noscript").remove()
  return $("body").text().replace(/ /g, " ").replace(/\s+/g, " ").trim()
}

/** Raw HTML including JSON-LD, whitespace-collapsed — useful for structured data embedded in scripts. */
export function rawText($: cheerio.CheerioAPI): string {
  return $.html().replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ")
}

/** Parse "1,23,456.78", "Rs. 400,500", "−2,852.09" etc. Returns NaN on failure. */
export function parseNumber(input: string | undefined | null): number {
  if (input == null) return NaN
  const cleaned = String(input).replace(/[−–]/g, "-").replace(/[^0-9.\-]/g, "")
  if (!cleaned || cleaned === "-" || cleaned === ".") return NaN
  return Number(cleaned)
}

export function round(n: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}
