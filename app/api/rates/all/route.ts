import { getAllGrouped } from "@/lib/data"
import { handle, json, preflight } from "@/lib/api"

export const dynamic = "force-dynamic"

/** GET /api/rates/all — all 6 categories grouped into international vs Pakistan, with timestamps. */
export async function GET() {
  return handle(async () => json({ generated_at: new Date().toISOString(), ...(await getAllGrouped()) }))
}

export const OPTIONS = preflight
