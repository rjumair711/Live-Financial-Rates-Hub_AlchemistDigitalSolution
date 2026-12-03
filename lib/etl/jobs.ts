import { currencyInterbankJob, currencyOpenJob } from "@/lib/etl/fetchers/currency"
import { goldInternationalJob, goldSarafaJob, silverInternationalJob, silverSarafaJob } from "@/lib/etl/fetchers/metals"
import { petroleumJob } from "@/lib/etl/fetchers/petroleum"
import { cryptoJob } from "@/lib/etl/fetchers/crypto"
import { stockJob } from "@/lib/etl/fetchers/stock"
import type { JobDefinition } from "@/lib/etl/types"

/**
 * Jobs grouped into dependency stages. Stage N may read values produced by
 * stages < N (e.g. crypto/Sarafa need USD/PKR; Sarafa formula needs intl spot).
 * Jobs inside one stage run in parallel.
 */
export const JOB_STAGES: JobDefinition[][] = [
  [currencyInterbankJob],
  [currencyOpenJob, goldInternationalJob, silverInternationalJob, cryptoJob, stockJob, petroleumJob],
  [goldSarafaJob, silverSarafaJob],
]

export const ALL_JOBS: JobDefinition[] = JOB_STAGES.flat()

export type SyncTier = "fast" | "daily" | "all"

export function jobsForTier(tier: SyncTier): JobDefinition[][] {
  if (tier === "all") return JOB_STAGES
  return JOB_STAGES.map((stage) => stage.filter((j) => j.tier === tier)).filter((s) => s.length)
}
