import { PETROLEUM_PRODUCTS, PETROLEUM_STATIC } from "@/lib/config"
import { getHtml, pageText, parseNumber, round } from "@/lib/etl/http"
import type { JobDefinition, Source } from "@/lib/etl/types"
import type { RateInput } from "@/types/market"

type Key = (typeof PETROLEUM_PRODUCTS)[number]["key"]
type Prices = Partial<Record<Key, { price: number; previous?: number }>>

function rows(prices: Prices): RateInput[] {
  return PETROLEUM_PRODUCTS.map((p, i) => {
    const entry = prices[p.key]
    if (!entry) throw new Error(`${p.name} price not found`)
    return {
      id: p.id,
      category: "petroleum",
      market_scope: "pakistan",
      symbol: p.symbol,
      name: p.name,
      unit: "litre",
      price_pkr: round(entry.price, 2),
      sort_order: i,
      reference_previous: entry.previous ?? null,
    }
  })
}

/** HamariWeb fuel table: "<label> <current> <previous>" per product. */
const hamariwebFuel: Source = {
  name: "HamariWeb (notified POL prices)",
  async fetch() {
    const $ = await getHtml("https://hamariweb.com/finance/petroleum_prices/")
    const text = pageText($)
    const prices: Prices = {}
    for (const p of PETROLEUM_PRODUCTS) {
      for (const label of p.labels) {
        const esc = label.replace(/[()]/g, "\\$&")
        // table form: "Petrol (Super) 312 310"
        const table = text.match(new RegExp(`${esc}\\s+([\\d,]+(?:\\.\\d+)?)\\s+([\\d,]+(?:\\.\\d+)?)\\b`, "i"))
        if (table) {
          prices[p.key] = { price: parseNumber(table[1]), previous: parseNumber(table[2]) }
          break
        }
        // sentence form: "Kerosene Oil: 257.67 per litre"
        const sentence = text.match(new RegExp(`${esc}:?\\s*(?:Rs\\.?\\s*)?([\\d,]+(?:\\.\\d+)?)\\s*(?:per litre|Ltr)`, "i"))
        if (sentence) {
          prices[p.key] = { price: parseNumber(sentence[1]) }
          break
        }
      }
    }
    return rows(prices)
  },
}

/** UrduPoint publishes petrol + diesel; kerosene/LDO filled from the static notification config. */
const urdupointFuel: Source = {
  name: "UrduPoint (petrol/diesel) + static config",
  async fetch() {
    const $ = await getHtml("https://www.urdupoint.com/business/petroleum-prices-in-pakistan.html")
    const text = pageText($)
    const petrol = text.match(/Petrol · per litre Rs\s*([\d,.]+).*?Previous price[^R]*Rs\s*([\d,.]+)/i)
    const diesel = text.match(/Diesel · per litre Rs\s*([\d,.]+).*?Previous price[^R]*Rs\s*([\d,.]+)/i)
    if (!petrol || !diesel) throw new Error("petrol/diesel not found")
    return rows({
      petrol: { price: parseNumber(petrol[1]), previous: parseNumber(petrol[2]) },
      hsd: { price: parseNumber(diesel[1]), previous: parseNumber(diesel[2]) },
      kerosene: { price: PETROLEUM_STATIC.prices.kerosene },
      ldo: { price: PETROLEUM_STATIC.prices.ldo },
    })
  },
}

const staticFuel: Source = {
  name: PETROLEUM_STATIC.source,
  async fetch() {
    const p = PETROLEUM_STATIC.prices
    return rows({ petrol: { price: p.petrol }, hsd: { price: p.hsd }, kerosene: { price: p.kerosene }, ldo: { price: p.ldo } })
  },
}

export const petroleumJob: JobDefinition = {
  name: "petroleum",
  category: "petroleum",
  label: "Petroleum (PKR/litre)",
  tier: "daily",
  expectedIds: PETROLEUM_PRODUCTS.map((p) => p.id),
  sources: [hamariwebFuel, urdupointFuel, staticFuel],
  crossCheck(inputs) {
    // Pakistani notified POL prices sit in a plausible band — guards against parsing a wrong column
    for (const r of inputs) if (r.price_pkr! < 50 || r.price_pkr! > 1000) throw new Error(`${r.id} implausible (${r.price_pkr})`)
  },
}
