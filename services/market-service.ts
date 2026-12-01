import { getRates, rates } from "@/data/mock-rates"
import { getHistory } from "@/data/mock-history"

export const marketService = {
  getAll: () => rates,
  getCategory: (category: string) => getRates(category),
  getHistory: (symbol: string, days: number) => getHistory(symbol, days),
  getTicker: () => rates.filter((rate) => ["gold-int", "gold-24", "silver-int", "usd", "petrol", "btc", "eth", "kse"].includes(rate.id)),
}
