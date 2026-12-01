import { Suspense } from "react"
import MarketPulse from "@/components/market-pulse"

export default function Page() {
  return <Suspense fallback={<main className="loading-screen">Loading MarketPulse…</main>}><MarketPulse /></Suspense>
}
