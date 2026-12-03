import { getTicker } from "@/lib/data"
import { handle, json, preflight } from "@/lib/api"

export const dynamic = "force-dynamic"

/** GET /api/ticker — compact payload for scrolling market tickers. */
export async function GET() {
  return handle(async () => json(await getTicker(), { maxAge: 60 }))
}

export const OPTIONS = preflight
