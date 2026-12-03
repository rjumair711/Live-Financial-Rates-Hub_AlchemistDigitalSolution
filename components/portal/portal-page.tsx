import MarketPulse from "@/components/market-pulse"
import { getLatestRates, getTicker } from "@/lib/data"
import type { MarketRate, TickerItem } from "@/types/market"

/** Server wrapper: preloads the latest snapshot so the first paint already shows live rates (no loading flash). */
export default async function PortalPage() {
  let rates: MarketRate[] = []
  let ticker: TickerItem[] = []
  try {
    ;[rates, { items: ticker }] = await Promise.all([getLatestRates(), getTicker()])
  } catch (e) {
    console.error("[portal] initial data load failed, client will retry:", e)
  }
  return <MarketPulse initialRates={rates} initialTicker={ticker} />
}
