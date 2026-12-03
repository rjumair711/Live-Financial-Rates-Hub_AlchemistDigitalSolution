import type { Metadata } from "next"
import { TickerStrip } from "@/components/portal/ticker-strip"
import { getTicker } from "@/lib/data"
import type { TickerItem } from "@/types/market"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Live Market Ticker", robots: { index: false } }

/**
 * Standalone embeddable ticker: <iframe src="https://<host>/widget/ticker?theme=dark">.
 * Query params: theme=dark|light, speed=<seconds per loop>.
 */
export default async function TickerWidget({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const theme = params.theme === "light" ? "light" : "dark"
  const speedRaw = Number(params.speed)
  const speed = Number.isFinite(speedRaw) && speedRaw >= 10 && speedRaw <= 300 ? speedRaw : undefined
  let items: TickerItem[] = []
  try {
    items = (await getTicker()).items
  } catch (e) {
    console.error("[widget] ticker load failed, client will retry:", e)
  }
  const portalUrl = process.env.NEXT_PUBLIC_SITE_URL || "/"
  return (
    <div className={`widget-page widget-${theme}-page`}>
      <TickerStrip initial={items} standalone theme={theme} speed={speed} portalUrl={portalUrl} />
    </div>
  )
}
