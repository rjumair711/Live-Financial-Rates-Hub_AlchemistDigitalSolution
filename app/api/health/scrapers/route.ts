import { getHealth } from "@/lib/data"
import { handle, json, preflight } from "@/lib/api"

export const dynamic = "force-dynamic"

/** GET /api/health/scrapers — last run / last success / fallback status per pipeline job. */
export async function GET() {
  return handle(async () => json(await getHealth(), { maxAge: 30 }))
}

export const OPTIONS = preflight
