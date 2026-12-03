import { timingSafeEqual } from "node:crypto"
import { errorJson, handle, json, preflight } from "@/lib/api"
import { runSync } from "@/lib/etl/sync"
import type { SyncTier } from "@/lib/etl/jobs"

export const dynamic = "force-dynamic"
export const maxDuration = 60

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return process.env.NODE_ENV !== "production" // open only in local dev when unset
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? ""
  const provided = bearer || req.headers.get("x-cron-secret") || ""
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

function tierOf(req: Request): SyncTier {
  const t = new URL(req.url).searchParams.get("tier")
  return t === "fast" || t === "daily" ? t : "all"
}

async function sync(req: Request) {
  return handle(async () => {
    if (!authorized(req)) return errorJson("Unauthorized", 401)
    const report = await runSync(tierOf(req))
    const failed = report.jobs.filter((j) => j.status === "failed").length
    return json({ ok: failed < report.jobs.length, ...report }, { maxAge: 0 })
  })
}

/** POST /api/cron/sync?tier=fast|daily|all — protected manual refresh (Bearer CRON_SECRET). */
export const POST = sync
/** GET is used by Vercel Cron, which sends `Authorization: Bearer $CRON_SECRET` automatically. */
export const GET = sync
export const OPTIONS = preflight
