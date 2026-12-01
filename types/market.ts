export interface MarketRate {
  id: string
  category: string
  market_scope: string
  symbol: string
  name: string
  purity_karat?: number
  unit: string
  buy_price?: number
  sell_price?: number
  price_usd?: number
  price_pkr?: number
  change_value: number
  change_percent: number
  source_name: string
  updated_at: string
}

export interface HistoryPoint {
  date: string
  value: number
}
