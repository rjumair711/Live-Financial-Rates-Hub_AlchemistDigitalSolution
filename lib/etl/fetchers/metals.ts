import {
  GRAMS_PER_TOLA,
  GRAMS_PER_TROY_OUNCE,
  KARAT_FACTOR,
  KARATS,
  SARAFA_GOLD_PARITY_TOLERANCE,
  SARAFA_GOLD_PREMIUM,
  SARAFA_SILVER_PARITY_TOLERANCE,
  SARAFA_SILVER_PREMIUM,
} from "@/lib/config"
import { getHtml, getJson, pageText, parseNumber, rawText, round } from "@/lib/etl/http"
import { contextValue, type EtlContext, type JobDefinition, type Source } from "@/lib/etl/types"
import { usdPkr } from "@/lib/etl/fetchers/currency"
import type { RateInput } from "@/types/market"

type Metal = "gold" | "silver"
const SYMBOL: Record<Metal, string> = { gold: "XAU", silver: "XAG" }

// =========================== International ===============================
function intlRows(metal: Metal, usdPerOz: number, ctx: EtlContext): RateInput[] {
  const fx = usdPkr(ctx)
  const perGram = usdPerOz / GRAMS_PER_TROY_OUNCE
  const name = metal === "gold" ? "Gold" : "Silver"
  return [
    {
      id: `${metal}-intl-oz`,
      category: metal,
      market_scope: "international",
      symbol: `${SYMBOL[metal]}/USD`,
      name: `International Spot ${name} (per troy ounce)`,
      unit: "oz",
      price_usd: round(usdPerOz, 4),
      price_pkr: round(usdPerOz * fx, 2),
      sort_order: 0,
    },
    {
      id: `${metal}-intl-gram`,
      category: metal,
      market_scope: "international",
      symbol: `${SYMBOL[metal]}/USD/g`,
      name: `International Spot ${name} (per gram)`,
      unit: "gram",
      price_usd: round(perGram, 4),
      price_pkr: round(perGram * fx, 2),
      sort_order: 1,
    },
  ]
}

const goldApi = (metal: Metal): Source => ({
  name: "Gold-API.com",
  async fetch(ctx) {
    const data = await getJson<{ price: number }>(`https://api.gold-api.com/price/${SYMBOL[metal]}`)
    return intlRows(metal, Number(data.price), ctx)
  },
})

const currencyApiMetal = (metal: Metal): Source => ({
  name: "Currency-API (jsDelivr) metals",
  async fetch(ctx) {
    const data = await getJson<{ usd: Record<string, number> }>(
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    )
    const ozPerUsd = data.usd[SYMBOL[metal].toLowerCase()]
    if (!ozPerUsd) throw new Error(`no ${SYMBOL[metal]} quote`)
    return intlRows(metal, 1 / ozPerUsd, ctx)
  },
})

/** PAX Gold (1 token = 1 fine troy ounce, fully gold-backed) as a tertiary gold proxy. */
const coingeckoPaxg: Source = {
  name: "CoinGecko PAXG (gold-backed token proxy)",
  async fetch(ctx) {
    const data = await getJson<{ "pax-gold": { usd: number } }>("https://api.coingecko.com/api/v3/simple/price?ids=pax-gold&vs_currencies=usd")
    return intlRows("gold", data["pax-gold"].usd, ctx)
  },
}

export const goldInternationalJob: JobDefinition = {
  name: "gold_international",
  category: "gold",
  label: "International Gold (XAU/USD)",
  tier: "fast",
  expectedIds: ["gold-intl-oz", "gold-intl-gram"],
  sources: [goldApi("gold"), currencyApiMetal("gold"), coingeckoPaxg],
}

export const silverInternationalJob: JobDefinition = {
  name: "silver_international",
  category: "silver",
  label: "International Silver (XAG/USD)",
  tier: "fast",
  expectedIds: ["silver-intl-oz", "silver-intl-gram"],
  sources: [goldApi("silver"), currencyApiMetal("silver")],
}

// ============================== Sarafa ====================================
const per10g = (perTola: number) => (perTola * 10) / GRAMS_PER_TOLA

function goldSarafaRows(rates: Record<number, number>, ctx: EtlContext): RateInput[] {
  const fx = usdPkr(ctx)
  const rows: RateInput[] = []
  KARATS.forEach((k, i) => {
    const tola = rates[k] ?? rates[24] * KARAT_FACTOR[k]
    for (const [unit, value, offset] of [["tola", tola, 0], ["10g", per10g(tola), 1]] as const) {
      rows.push({
        id: `gold-${k}k-${unit}`,
        category: "gold",
        market_scope: "sarafa",
        symbol: `${k}K`,
        name: `Gold ${k}K (per ${unit === "tola" ? "Tola" : "10 Grams"})`,
        purity_karat: k,
        unit,
        price_pkr: Math.round(value),
        price_usd: round(value / fx, 2),
        sort_order: 10 + i * 2 + offset,
      })
    }
  })
  return rows
}

/** Formula fallback: international spot × USD/PKR × tola weight × local premium. */
function goldParityPerTola(ctx: EtlContext, premium = 0): number | null {
  const oz = contextValue(ctx, "gold-intl-oz", "price_usd")
  if (!oz) return null
  return (oz / GRAMS_PER_TROY_OUNCE) * GRAMS_PER_TOLA * usdPkr(ctx) * (1 + premium)
}

const goldPk: Source = {
  name: "GOLD.pk (Karachi Sarafa)",
  async fetch(ctx) {
    const $ = await getHtml("https://gold.pk/")
    const text = pageText($)
    const t24 = parseNumber(text.match(/Rs\.?\s*([\d,]+(?:\.\d+)?)\s*24 Karat Gold Rate \(1 Tola\)/i)?.[1]) ||
      parseNumber(text.match(/24 karat is Rs\.?\s*([\d,]+)/i)?.[1])
    if (!t24) throw new Error("24K tola rate not found")
    const rates: Record<number, number> = { 24: t24 }
    const k22 = text.match(/22 Karat[^.]*?Rs\.?\s*([\d,]+)/i)?.[1]
    const k21 = text.match(/21 karat[^.]*?Rs\.?\s*([\d,]+)/i)?.[1]
    const k18 = text.match(/18k[^.]*?Rs\.?\s*([\d,]+(?:\.\d+)?)/i)?.[1]
    if (k22) rates[22] = parseNumber(k22)
    if (k21) rates[21] = parseNumber(k21)
    if (k18) rates[18] = parseNumber(k18)
    return goldSarafaRows(rates, ctx)
  },
}

const hamariwebGold: Source = {
  name: "HamariWeb (APGJSA Sarafa)",
  async fetch(ctx) {
    const $ = await getHtml("https://hamariweb.com/finance/gold_rate/")
    const text = rawText($)
    const t24 = parseNumber(text.match(/PKR\s*([\d,]+)\s*per tola for 24K/i)?.[1])
    if (!t24) throw new Error("24K tola rate not found")
    return goldSarafaRows({ 24: t24 }, ctx)
  },
}

const goldFormula: Source = {
  name: "Formula fallback (Intl spot × USD/PKR × tola + premium)",
  async fetch(ctx) {
    const t24 = goldParityPerTola(ctx, SARAFA_GOLD_PREMIUM)
    if (!t24) throw new Error("no international gold price available for formula")
    return goldSarafaRows({ 24: t24 }, ctx)
  },
}

export const goldSarafaJob: JobDefinition = {
  name: "gold_sarafa",
  category: "gold",
  label: "Pakistan Sarafa Gold (24K/22K/21K/18K)",
  tier: "daily",
  expectedIds: KARATS.flatMap((k) => [`gold-${k}k-tola`, `gold-${k}k-10g`]),
  sources: [goldPk, hamariwebGold, goldFormula],
  crossCheck(inputs, ctx) {
    const parity = goldParityPerTola(ctx)
    const t24 = inputs.find((r) => r.id === "gold-24k-tola")?.price_pkr
    if (parity && t24 && Math.abs(t24 / parity - 1) > SARAFA_GOLD_PARITY_TOLERANCE) {
      throw new Error(`24K tola ${t24} deviates >${SARAFA_GOLD_PARITY_TOLERANCE * 100}% from intl parity ${Math.round(parity)}`)
    }
  },
}

// ------------------------------ Silver Sarafa -----------------------------
function silverSarafaRows(perTola: number, ctx: EtlContext): RateInput[] {
  const fx = usdPkr(ctx)
  return (
    [
      ["tola", perTola, 10],
      ["10g", per10g(perTola), 11],
    ] as const
  ).map(([unit, value, sort]) => ({
    id: `silver-${unit}`,
    category: "silver",
    market_scope: "sarafa",
    symbol: "Silver",
    name: `Silver (per ${unit === "tola" ? "Tola" : "10 Grams"})`,
    unit,
    price_pkr: Math.round(value),
    price_usd: round(value / fx, 2),
    sort_order: sort,
  }))
}

function silverParityPerTola(ctx: EtlContext, premium = 0): number | null {
  const oz = contextValue(ctx, "silver-intl-oz", "price_usd")
  if (!oz) return null
  return (oz / GRAMS_PER_TROY_OUNCE) * GRAMS_PER_TOLA * usdPkr(ctx) * (1 + premium)
}

const hamariwebSilver: Source = {
  name: "HamariWeb (Sarafa silver)",
  async fetch(ctx) {
    const $ = await getHtml("https://hamariweb.com/finance/silver_rate/")
    const text = rawText($)
    const tola =
      parseNumber(text.match(/silver rate in Pakistan is\s*(?:Rs\.?\s*)?([\d,]+)\s*for 1 tola/i)?.[1]) ||
      parseNumber(text.match(/PER TOLA\s+10 GRAMS\s+CHANGE\s+\w+ \d+, \d+\s+Rs\.\s*([\d,]+)/i)?.[1])
    if (!tola) throw new Error("silver tola rate not found")
    return silverSarafaRows(tola, ctx)
  },
}

const urdupointSilver: Source = {
  name: "UrduPoint (Sarafa silver)",
  async fetch(ctx) {
    const $ = await getHtml("https://www.urdupoint.com/business/silver-rates-in-pakistan.html")
    const text = pageText($)
    const tola = parseNumber(text.match(/Silver \/ tola\s+\d+\s+\w+\s+Rs\s*([\d,]+)/i)?.[1])
    if (!tola) throw new Error("silver tola rate not found")
    return silverSarafaRows(tola, ctx)
  },
}

const silverFormula: Source = {
  name: "Formula fallback (Intl spot × USD/PKR × tola + premium)",
  async fetch(ctx) {
    const tola = silverParityPerTola(ctx, SARAFA_SILVER_PREMIUM)
    if (!tola) throw new Error("no international silver price available for formula")
    return silverSarafaRows(tola, ctx)
  },
}

export const silverSarafaJob: JobDefinition = {
  name: "silver_sarafa",
  category: "silver",
  label: "Pakistan Sarafa Silver",
  tier: "daily",
  expectedIds: ["silver-tola", "silver-10g"],
  sources: [hamariwebSilver, urdupointSilver, silverFormula],
  crossCheck(inputs, ctx) {
    const parity = silverParityPerTola(ctx)
    const tola = inputs.find((r) => r.id === "silver-tola")?.price_pkr
    if (parity && tola && Math.abs(tola / parity - 1) > SARAFA_SILVER_PARITY_TOLERANCE) {
      throw new Error(`silver tola ${tola} deviates >${SARAFA_SILVER_PARITY_TOLERANCE * 100}% from intl parity ${Math.round(parity)}`)
    }
  },
}
