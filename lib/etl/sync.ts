import { getRepository } from "@/lib/db/repository"
import { jobsForTier, type SyncTier } from "@/lib/etl/jobs"
import type { EtlContext, JobDefinition } from "@/lib/etl/types"
import { assertValid, computeChange, isValidNumber, primaryValue } from "@/lib/etl/validation"
import type { JobStatus, MarketRate, RateInput, ScraperLog } from "@/types/market"

export interface JobReport {
  job: string
  category: string
  status: JobStatus
  source: string | null
  records: number
  execution_ms: number
  errors: string[]
}

export interface SyncReport {
  tier: SyncTier
  storage: "supabase" | "memory"
  started_at: string
  duration_ms: number
  records_updated: number
  jobs: JobReport[]
}

/** USD-quoted instruments report change in USD; everything else in PKR. */
function changeBasis(r: Pick<RateInput, "category" | "market_scope" | "price_usd" | "price_pkr" | "sell_price">): number | null {
  if (r.market_scope === "international" && r.price_usd != null) return r.price_usd
  return primaryValue(r)
}

async function runJob(job: JobDefinition, ctx: EtlContext): Promise<{ report: JobReport; inputs: RateInput[] }> {
  const started = Date.now()
  const errors: string[] = []
  for (const [index, source] of job.sources.entries()) {
    try {
      const inputs = await source.fetch(ctx)
      assertValid(inputs, ctx.previous, job.expectedIds)
      job.crossCheck?.(inputs, ctx)
      inputs.forEach((i) => ctx.current.set(i.id, i))
      return {
        inputs,
        report: {
          job: job.name,
          category: job.category,
          status: index === 0 ? "success" : "fallback_used",
          source: source.name,
          records: inputs.length,
          execution_ms: Date.now() - started,
          errors,
        },
      }
    } catch (e) {
      errors.push(`${source.name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return {
    inputs: [],
    report: { job: job.name, category: job.category, status: "failed", source: null, records: 0, execution_ms: Date.now() - started, errors },
  }
}

let inFlight: Promise<SyncReport> | null = null

/** Run the ETL pipeline for a tier. Concurrent calls in the same process share one run. */
export function runSync(tier: SyncTier = "all"): Promise<SyncReport> {
  if (!inFlight) inFlight = doSync(tier).finally(() => (inFlight = null))
  return inFlight
}

async function doSync(tier: SyncTier): Promise<SyncReport> {
  const repo = getRepository()
  const startedAt = new Date()
  const previous = new Map((await repo.getLatest()).map((r) => [r.id, r]))
  const ctx: EtlContext = { previous, current: new Map() }

  const reports: JobReport[] = []
  const produced: { job: JobDefinition; status: JobStatus; source: string; inputs: RateInput[] }[] = []

  for (const stage of jobsForTier(tier)) {
    const results = await Promise.all(stage.map((job) => runJob(job, ctx)))
    results.forEach((res, i) => {
      reports.push(res.report)
      if (res.report.status !== "failed") produced.push({ job: stage[i], status: res.report.status, source: res.report.source!, inputs: res.inputs })
    })
  }

  // 24h change reference points from rate_history (best effort)
  let reference = new Map<string, { price_usd: number | null; price_pkr: number | null }>()
  try {
    reference = await repo.getReference24h()
  } catch (e) {
    console.warn("[sync] 24h reference unavailable:", e)
  }

  const now = new Date().toISOString()
  const rows: MarketRate[] = []
  for (const { status, source, inputs } of produced) {
    for (const input of inputs) {
      const current = changeBasis(input)!
      const hist = reference.get(input.id)
      const prev = previous.get(input.id)
      const ref = isValidNumber(input.reference_previous)
        ? input.reference_previous
        : hist
          ? changeBasis({ ...input, price_usd: hist.price_usd, price_pkr: hist.price_pkr, sell_price: hist.price_pkr })
          : prev
            ? changeBasis(prev)
            : null
      const { reference_previous: _omit, ...rest } = input
      void _omit
      rows.push({
        ...rest,
        purity_karat: input.purity_karat ?? null,
        buy_price: input.buy_price ?? null,
        sell_price: input.sell_price ?? null,
        price_usd: input.price_usd ?? null,
        price_pkr: input.price_pkr ?? null,
        ...computeChange(current, ref),
        source_name: source,
        is_fallback: status === "fallback_used",
        updated_at: now,
      })
    }
  }

  await repo.upsertLatest(rows)
  await repo.insertHistory(rows.map((r) => ({ rate_id: r.id, price_usd: r.price_usd, price_pkr: r.price_pkr, recorded_at: now })))
  const logs: ScraperLog[] = reports.map((r) => ({
    job_name: r.job,
    status: r.status,
    records_updated: r.records,
    source_used: r.source,
    error_message: r.errors.length ? r.errors.join(" | ").slice(0, 2000) : null,
    execution_ms: r.execution_ms,
    ran_at: now,
  }))
  await repo.insertLogs(logs)
  if (tier !== "fast") await repo.prune().catch(() => undefined)

  return {
    tier,
    storage: repo.kind,
    started_at: startedAt.toISOString(),
    duration_ms: Date.now() - startedAt.getTime(),
    records_updated: rows.length,
    jobs: reports,
  }
}
