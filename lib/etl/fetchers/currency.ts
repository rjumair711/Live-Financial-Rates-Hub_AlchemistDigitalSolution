import { DEFAULT_USD_PKR, INTERBANK_HALF_SPREAD, OPEN_MARKET_PREMIUM, TRACKED_CURRENCIES } from "@/lib/config"
import { getHtml, getJson, pageText, parseNumber, round } from "@/lib/etl/http"
import { contextValue, type EtlContext, type JobDefinition, type Source } from "@/lib/etl/types"
import type { MarketScope, RateInput } from "@/types/market"

export const currencyId = (code: string, scope: "interbank" | "open") => `${code.toLowerCase()}-pkr-${scope}`

function makeRow(code: string, scope: "interbank" | "open", buy: number, sell: number, ctxUsdPkr: number | null, index: number): RateInput {
  const meta = TRACKED_CURRENCIES.find((c) => c.code === code)!
  const market_scope: MarketScope = scope === "interbank" ? "pakistan_interbank" : "pakistan_open"
  const mid = (buy + sell) / 2
  return {
    id: currencyId(code, scope),
    category: "currency",
    market_scope,
    symbol: `${code}/PKR`,
    name: `${meta.name} (${scope === "interbank" ? "Interbank" : "Open Market"})`,
    unit: "PKR",
    buy_price: round(buy, 4),
    sell_price: round(sell, 4),
    price_pkr: round(sell, 4),
    price_usd: code === "USD" ? 1 : ctxUsdPkr ? round(mid / ctxUsdPkr, 6) : null,
    sort_order: (scope === "interbank" ? 0 : 10) + index,
  }
}

/** Parse a forex.com.pk style table: "<Currency name> <buy> <sell>" in page text. */
function parseBuySellTable(text: string): Map<string, { buy: number; sell: number }> {
  const out = new Map<string, { buy: number; sell: number }>()
  for (const c of TRACKED_CURRENCIES) {
    for (const alias of c.aliases) {
      const re = new RegExp(`${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+([\\d.,]+)\\s+([\\d.,]+)`, "i")
      const m = text.match(re)
      if (m) {
        out.set(c.code, { buy: parseNumber(m[1]), sell: parseNumber(m[2]) })
        break
      }
    }
  }
  return out
}

/** PKR per unit of each tracked currency, from a USD-based mid-rate table. */
function crossFromUsdTable(table: Record<string, number>): Map<string, number> {
  const pkr = table.PKR ?? table.pkr
  const out = new Map<string, number>()
  if (!pkr) return out
  for (const c of TRACKED_CURRENCIES) {
    const perUsd = c.code === "USD" ? 1 : table[c.code] ?? table[c.code.toLowerCase()]
    if (perUsd) out.set(c.code, pkr / perUsd)
  }
  return out
}

function midToRows(mids: Map<string, number>, scope: "interbank" | "open"): RateInput[] {
  const usd = mids.get("USD") ?? null
  return TRACKED_CURRENCIES.map((c, i) => {
    const mid = mids.get(c.code)
    if (!mid) throw new Error(`no ${c.code} rate`)
    const [b, s] =
      scope === "interbank"
        ? [mid * (1 - INTERBANK_HALF_SPREAD), mid * (1 + INTERBANK_HALF_SPREAD)]
        : [mid * (1 + OPEN_MARKET_PREMIUM.buy), mid * (1 + OPEN_MARKET_PREMIUM.sell)]
    return makeRow(c.code, scope, b, s, usd, i)
  })
}

// ---------------------------- Interbank ----------------------------------
/** Official USD pegs (units per 1 USD). */
const USD_PEGS: Record<string, number> = { AED: 3.6725, SAR: 3.75 }

const forexPkInterbank: Source = {
  name: "Forex.com.pk Interbank",
  async fetch() {
    const $ = await getHtml("https://www.forex.com.pk/inter_bank_rates.asp")
    const table = parseBuySellTable(pageText($))
    const usd = table.get("USD")
    // The interbank board omits some USD-pegged currencies (AED, sometimes SAR): derive them from USD via the official peg.
    for (const [code, perUsd] of Object.entries(USD_PEGS)) {
      if (!table.has(code) && usd) table.set(code, { buy: usd.buy / perUsd, sell: usd.sell / perUsd })
    }
    return TRACKED_CURRENCIES.map((c, i) => {
      const r = table.get(c.code)
      if (!r) throw new Error(`interbank ${c.code} not found`)
      return makeRow(c.code, "interbank", r.buy, r.sell, usd ? (usd.buy + usd.sell) / 2 : null, i)
    })
  },
}

const exchangeRateApi: Source = {
  name: "ExchangeRate-API (open.er-api.com)",
  async fetch() {
    const data = await getJson<{ result: string; rates: Record<string, number> }>("https://open.er-api.com/v6/latest/USD")
    if (data.result !== "success") throw new Error("ExchangeRate-API returned non-success")
    return midToRows(crossFromUsdTable(data.rates), "interbank")
  },
}

const fawazCurrencyApi: Source = {
  name: "Currency-API (jsDelivr)",
  async fetch() {
    const data = await getJson<{ usd: Record<string, number> }>(
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    )
    return midToRows(crossFromUsdTable(data.usd), "interbank")
  },
}

// ---------------------------- Open market --------------------------------
const forexPkOpen: Source = {
  name: "Forex.com.pk Open Market",
  async fetch(ctx) {
    const $ = await getHtml("https://www.forex.com.pk/open_market_rates.asp")
    const table = parseBuySellTable(pageText($))
    const usdPkr = contextValue(ctx, currencyId("USD", "interbank"), "price_pkr")
    return TRACKED_CURRENCIES.map((c, i) => {
      const r = table.get(c.code)
      if (!r) throw new Error(`open market ${c.code} not found`)
      return makeRow(c.code, "open", r.buy, r.sell, usdPkr, i)
    })
  },
}

const derivedOpen: Source = {
  name: "Derived (interbank + open-market spread)",
  async fetch(ctx) {
    const mids = new Map<string, number>()
    for (const c of TRACKED_CURRENCIES) {
      const buy = contextValue(ctx, currencyId(c.code, "interbank"), "buy_price")
      const sell = contextValue(ctx, currencyId(c.code, "interbank"), "sell_price")
      if (buy && sell) mids.set(c.code, (buy + sell) / 2)
    }
    return midToRows(mids, "open")
  },
}

const ids = (scope: "interbank" | "open") => TRACKED_CURRENCIES.map((c) => currencyId(c.code, scope))

export const currencyInterbankJob: JobDefinition = {
  name: "currency_interbank",
  category: "currency",
  label: "PKR Interbank FX",
  tier: "fast",
  expectedIds: ids("interbank"),
  sources: [forexPkInterbank, exchangeRateApi, fawazCurrencyApi],
}

export const currencyOpenJob: JobDefinition = {
  name: "currency_open",
  category: "currency",
  label: "PKR Open Market FX",
  tier: "fast",
  expectedIds: ids("open"),
  sources: [forexPkOpen, derivedOpen],
  crossCheck(inputs, ctx) {
    // open market should sit within ±5% of interbank — protects against mis-parsed columns
    for (const r of inputs) {
      const code = r.symbol.split("/")[0]
      const ib = contextValue(ctx, currencyId(code, "interbank"), "sell_price")
      if (ib && Math.abs(r.sell_price! / ib - 1) > 0.05) throw new Error(`${r.id} deviates >5% from interbank (${r.sell_price} vs ${ib})`)
    }
  },
}

/** USD/PKR used for crypto + formula conversions. */
export function usdPkr(ctx: EtlContext): number {
  const buy = contextValue(ctx, currencyId("USD", "interbank"), "buy_price")
  const sell = contextValue(ctx, currencyId("USD", "interbank"), "sell_price")
  return buy && sell ? (buy + sell) / 2 : DEFAULT_USD_PKR
}
