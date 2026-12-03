import { getHtml, pageText, parseNumber, round } from "@/lib/etl/http"
import type { JobDefinition, Source } from "@/lib/etl/types"
import type { RateInput } from "@/types/market"

function row(value: number, change: number, source: string): RateInput {
  if (!Number.isFinite(change)) throw new Error(`${source}: change not parsed`)
  return {
    id: "kse100",
    category: "stock",
    market_scope: "pakistan",
    symbol: "KSE100",
    name: "PSX KSE-100 Index",
    unit: "points",
    price_pkr: round(value, 2),
    sort_order: 0,
    // previous close published by PSX → official daily point/percentage change
    reference_previous: round(value - change, 2),
  }
}

/** PSX Data Portal homepage — index strip: .topIndices__item (name / val / change). */
const psxDps: Source = {
  name: "PSX Data Portal (dps.psx.com.pk)",
  async fetch() {
    const $ = await getHtml("https://dps.psx.com.pk/")
    let value = NaN
    let change = NaN
    $(".topIndices__item").each((_, el) => {
      if ($(el).find(".topIndices__item__name").text().trim() === "KSE100") {
        value = parseNumber($(el).find(".topIndices__item__val").text())
        change = parseNumber($(el).find(".topIndices__item__change").text())
      }
    })
    if (!Number.isFinite(value)) {
      // markup changed → fall back to text pattern "KSE100 174,242.79 -2852.09 (-1.61%)"
      const m = pageText($).match(/KSE100\s+([\d,]+\.\d+)\s+([−+-]?[\d,]+\.\d+)\s+\(/)
      if (m) [value, change] = [parseNumber(m[1]), parseNumber(m[2])]
    }
    if (!Number.isFinite(value)) throw new Error("KSE100 not found")
    return [row(value, change, "PSX")]
  },
}

/** UrduPoint business market strip: "KSE-100 3 Dec 174,242.79 ▼ −2,852.09". */
const urdupointKse: Source = {
  name: "UrduPoint market strip",
  async fetch() {
    const $ = await getHtml("https://www.urdupoint.com/business/gold-rates-in-pakistan.html")
    const m = pageText($).match(/KSE-100\s+\d{1,2}\s+\w{3}\s+([\d,]+\.\d+)\s+([▲▼])\s+[−+-]?([\d,]+\.\d+)/)
    if (!m) throw new Error("KSE-100 not found")
    const change = parseNumber(m[3]) * (m[2] === "▼" ? -1 : 1)
    return [row(parseNumber(m[1]), change, "UrduPoint")]
  },
}

export const stockJob: JobDefinition = {
  name: "stock",
  category: "stock",
  label: "PSX KSE-100",
  tier: "fast",
  expectedIds: ["kse100"],
  sources: [psxDps, urdupointKse],
}
