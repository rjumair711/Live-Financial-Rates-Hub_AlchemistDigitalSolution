import { getHistory } from "@/lib/data"
import { errorJson, handle, json, preflight } from "@/lib/api"

export const dynamic = "force-dynamic"

/** GET /api/rates/history/[symbol]?days=7 — bucketed time-series for trend charts (1–365 days). */
export async function GET(req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  return handle(async () => {
    const { symbol } = await params
    const daysParam = Number(new URL(req.url).searchParams.get("days") ?? 7)
    const days = Number.isFinite(daysParam) ? Math.min(365, Math.max(1, Math.round(daysParam))) : 7
    const data = await getHistory(decodeURIComponent(symbol), days)
    if (!data) return errorJson(`No rate found for "${symbol}". Use a rate id (e.g. gold-24k-tola) or symbol (e.g. XAU-USD, USD-PKR, BTC).`, 404)
    return json(data, { maxAge: 300 })
  })
}

export const OPTIONS = preflight
