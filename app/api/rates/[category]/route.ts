import { getLatestRates, groupCategory, resolveCategory } from "@/lib/data"
import { errorJson, handle, json, preflight } from "@/lib/api"
import { CATEGORIES } from "@/types/market"

export const dynamic = "force-dynamic"

/** GET /api/rates/[category] — gold | silver | currency | petroleum | crypto | stock (aliases: currencies, fuel, psx …) */
export async function GET(_req: Request, { params }: { params: Promise<{ category: string }> }) {
  return handle(async () => {
    const { category: raw } = await params
    const category = resolveCategory(raw)
    if (!category) return errorJson(`Unknown category "${raw}". Use one of: ${CATEGORIES.join(", ")}`, 404)
    return json({ generated_at: new Date().toISOString(), ...groupCategory(category, await getLatestRates()) })
  })
}

export const OPTIONS = preflight
