import { getJson, round } from "@/lib/etl/http"
import type { EtlContext, JobDefinition, Source } from "@/lib/etl/types"
import { usdPkr } from "@/lib/etl/fetchers/currency"
import type { RateInput } from "@/types/market"

const COINS = [
  { id: "btc", symbol: "BTC", name: "Bitcoin", gecko: "bitcoin" },
  { id: "eth", symbol: "ETH", name: "Ethereum", gecko: "ethereum" },
  { id: "usdt", symbol: "USDT", name: "Tether", gecko: "tether" },
] as const

function rows(prices: Record<string, number>, ctx: EtlContext): RateInput[] {
  const fx = usdPkr(ctx)
  return COINS.map((c, i) => {
    const usd = prices[c.id]
    if (!usd) throw new Error(`${c.symbol} price missing`)
    return {
      id: c.id,
      category: "crypto",
      market_scope: "international",
      symbol: c.symbol,
      name: c.name,
      unit: "coin",
      price_usd: round(usd, c.id === "usdt" ? 4 : 2),
      price_pkr: round(usd * fx, 2),
      sort_order: i,
    }
  })
}

const coingecko: Source = {
  name: "CoinGecko",
  async fetch(ctx) {
    const data = await getJson<Record<string, { usd: number }>>(
      `https://api.coingecko.com/api/v3/simple/price?ids=${COINS.map((c) => c.gecko).join(",")}&vs_currencies=usd`,
    )
    return rows(Object.fromEntries(COINS.map((c) => [c.id, data[c.gecko]?.usd])), ctx)
  },
}

/** Binance public market-data mirror (no key, not geo-restricted). USDT priced via USDC/USDT. */
const binance: Source = {
  name: "Binance public API",
  async fetch(ctx) {
    const symbols = encodeURIComponent(JSON.stringify(["BTCUSDT", "ETHUSDT", "USDCUSDT"]))
    const data = await getJson<{ symbol: string; price: string }[]>(`https://data-api.binance.vision/api/v3/ticker/price?symbols=${symbols}`)
    const p = Object.fromEntries(data.map((d) => [d.symbol, Number(d.price)]))
    const usdtUsd = p.USDCUSDT ? 1 / p.USDCUSDT : 1
    return rows({ btc: p.BTCUSDT * usdtUsd, eth: p.ETHUSDT * usdtUsd, usdt: usdtUsd }, ctx)
  },
}

export const cryptoJob: JobDefinition = {
  name: "crypto",
  category: "crypto",
  label: "Crypto (BTC/ETH/USDT)",
  tier: "fast",
  expectedIds: COINS.map((c) => c.id),
  sources: [coingecko, binance],
}
