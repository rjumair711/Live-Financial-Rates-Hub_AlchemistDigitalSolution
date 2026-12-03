// Central constants for the ETL engine.

export const GRAMS_PER_TROY_OUNCE = 31.1034768
export const GRAMS_PER_TOLA = 11.664

/** Purity factor relative to 24K. */
export const KARAT_FACTOR: Record<number, number> = { 24: 1, 22: 22 / 24, 21: 21 / 24, 18: 18 / 24 }
export const KARATS = [24, 22, 21, 18] as const

/** Reject any value that moved more than this fraction vs the previous DB snapshot in one run. */
export const MAX_SPIKE_RATIO = 0.3

/** Local Sarafa premium over international parity, used by the formula fallback. */
export const SARAFA_GOLD_PREMIUM = Number(process.env.SARAFA_GOLD_PREMIUM ?? 0.015)
export const SARAFA_SILVER_PREMIUM = Number(process.env.SARAFA_SILVER_PREMIUM ?? 0.07)

/** Max deviation of a scraped Sarafa rate from international parity before it is treated as a parse error. */
export const SARAFA_GOLD_PARITY_TOLERANCE = 0.15
export const SARAFA_SILVER_PARITY_TOLERANCE = 0.3

/** Spreads used when a source only publishes a mid rate. */
export const INTERBANK_HALF_SPREAD = 0.001
export const OPEN_MARKET_PREMIUM = { buy: 0.004, sell: 0.016 }

/** Last-resort constant if neither a live nor a stored USD/PKR rate exists. */
export const DEFAULT_USD_PKR = 280

export const TRACKED_CURRENCIES = [
  { code: "USD", name: "US Dollar", aliases: ["US Dollar", "U.S. Dollar"] },
  { code: "EUR", name: "Euro", aliases: ["Euro"] },
  { code: "GBP", name: "British Pound", aliases: ["UK Pound Sterling", "UK Pound", "British Pound"] },
  { code: "SAR", name: "Saudi Riyal", aliases: ["Saudi Riyal"] },
  { code: "AED", name: "UAE Dirham", aliases: ["U.A.E Dirham", "UAE Dirham", "U.A.E. Dirham"] },
] as const

/**
 * Static fallback for notified petroleum prices (PKR/litre).
 * Update when OGRA/Finance Division notifies a revision; used only if every scraper fails.
 */
export const PETROLEUM_STATIC = {
  effective_from: "2026-12-03",
  source: "Static config (Govt. notification 03-Dec-2026)",
  prices: {
    petrol: 312.0,
    hsd: 340.0,
    kerosene: 257.67,
    ldo: 207.27,
  },
}

export const PETROLEUM_PRODUCTS = [
  { key: "petrol", id: "petrol-super", symbol: "PETROL", name: "Petrol (Super)", labels: ["Petrol (Super)", "Super Petrol", "Petrol"] },
  { key: "hsd", id: "diesel-hsd", symbol: "HSD", name: "High-Speed Diesel", labels: ["High Speed Diesel", "HSD", "Diesel"] },
  { key: "kerosene", id: "kerosene", symbol: "KO", name: "Kerosene Oil", labels: ["Kerosene Oil", "Kerosene"] },
  { key: "ldo", id: "light-diesel", symbol: "LDO", name: "Light Diesel Oil", labels: ["Light Diesel Oil", "Light Speed Diesel", "LDO"] },
] as const

export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
