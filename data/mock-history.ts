import type { HistoryPoint } from "@/types/market"

export function getHistory(symbol: string, days: number): HistoryPoint[] {
  const seeds: Record<string, number> = { Gold: 2338, Silver: 29.4, "USD/PKR": 278, Bitcoin: 67420, Ethereum: 3520, "KSE-100": 74562 }
  const base = seeds[symbol] ?? 100
  return Array.from({ length: days }, (_, index) => {
    const wave = Math.sin(index * 0.71) * base * 0.012 + Math.cos(index * 0.23) * base * 0.007
    const drift = (index / days - 0.45) * base * 0.025
    const sampleDate = new Date(Date.UTC(2025, 5, 2 - (days - index - 1)))
    return { date: sampleDate.toLocaleDateString("en-PK", { day: "numeric", month: "short", timeZone: "UTC" }), value: Math.round((base + wave + drift) * 100) / 100 }
  })
}
