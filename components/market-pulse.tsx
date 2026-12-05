"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUpRight, BarChart3, Bitcoin, Check, ChevronDown,
  Clock3, Coins, Copy, DollarSign, Fuel, Menu, Moon, RefreshCw, Search, ShieldCheck, Sun, X,
} from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { MarketDataProvider, useHealth, useHistory, useMarket, type HealthPayload } from "@/components/portal/market-data"
import { TickerStrip } from "@/components/portal/ticker-strip"
import {
  changeUnit, displayValue, fmt, headlineValue, pkr, pktDateTime, pktTime, psxOpen, timeAgo, unitLabel, usd,
} from "@/lib/format"
import { GRAMS_PER_TOLA, GRAMS_PER_TROY_OUNCE } from "@/lib/config"
import type { Category, MarketRate, TickerItem } from "@/types/market"

// ----------------------------------------------------------------------------
// Static maps
// ----------------------------------------------------------------------------
const nav = [
  { label: "Overview", href: "/" },
  { label: "Gold", href: "/gold" },
  { label: "Silver", href: "/silver" },
  { label: "Currencies", href: "/currencies" },
  { label: "Petroleum", href: "/petroleum" },
  { label: "Crypto", href: "/crypto" },
  { label: "PSX", href: "/stocks" },
]

const slugToCategory: Record<string, Category> = {
  gold: "gold", silver: "silver", currencies: "currency", petroleum: "petroleum", crypto: "crypto", stocks: "stock",
}
const categoryToSlug: Record<Category, string> = {
  gold: "gold", silver: "silver", currency: "currencies", petroleum: "petroleum", crypto: "crypto", stock: "stocks",
}

const CHART_ASSETS = [
  { label: "Gold (XAU/USD)", id: "gold-intl-oz", field: "price_usd", prefix: "$", color: "#c79626" },
  { label: "Gold 24K / Tola", id: "gold-24k-tola", field: "price_pkr", prefix: "Rs ", color: "#b7791f" },
  { label: "Silver (XAG/USD)", id: "silver-intl-oz", field: "price_usd", prefix: "$", color: "#64748b" },
  { label: "USD/PKR", id: "usd-pkr-interbank", field: "price_pkr", prefix: "Rs ", color: "#2563eb" },
  { label: "Bitcoin", id: "btc", field: "price_usd", prefix: "$", color: "#f7931a" },
  { label: "Ethereum", id: "eth", field: "price_usd", prefix: "$", color: "#7564d8" },
  { label: "KSE-100", id: "kse100", field: "price_pkr", prefix: "", color: "#16a34a" },
  { label: "Petrol (Super)", id: "petrol-super", field: "price_pkr", prefix: "Rs ", color: "#0e7490" },
] as const

const CURRENCIES = ["USD", "EUR", "GBP", "SAR", "AED"] as const

// ----------------------------------------------------------------------------
// Small building blocks
// ----------------------------------------------------------------------------
function Change({ value, percent = false, unit = "" }: { value: number; percent?: boolean; unit?: string }) {
  const up = value >= 0
  return (
    <span className={`change ${up ? "up" : "down"}`}>
      {up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {up ? "+" : ""}
      {unit && !percent && unit !== "pts" ? `${unit} ` : ""}
      {fmt(value, 2)}
      {percent ? "%" : unit === "pts" ? " pts" : ""}
    </span>
  )
}

function Sparkline({ id, field, up }: { id: string; field: "price_usd" | "price_pkr"; up: boolean }) {
  const points = useHistory(id, 7)
  const values = (points ?? []).map((p) => p[field]).filter((v): v is number => v != null)
  if (values.length < 2) return <svg className={`sparkline ${up ? "up" : "down"}`} viewBox="0 0 88 28" aria-hidden="true" />
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 88},${26 - ((v - min) / span) * 24}`).join(" ")
  return (
    <svg className={`sparkline ${up ? "up" : "down"}`} viewBox="0 0 88 28" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  )
}

/** Relative time that is hydration-safe: absolute PKT time on the server, "x min ago" after mount. */
function Ago({ iso }: { iso: string | null | undefined }) {
  const [now, setNow] = useState(0)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  return <>{now ? timeAgo(iso) : pktTime(iso)}</>
}

function SourceTag({ rate }: { rate?: MarketRate }) {
  if (!rate) return null
  return <span className="source-tag" title={rate.source_name}>{rate.is_fallback ? "FALLBACK SOURCE" : "LIVE"}</span>
}

// ----------------------------------------------------------------------------
// Header + search
// ----------------------------------------------------------------------------
function statusText(h: HealthPayload | null) {
  if (!h) return { text: "Checking feeds…", tone: "ok" }
  if (h.status === "operational") return { text: "All feeds normal", tone: "ok" }
  if (h.status === "operational_with_fallbacks") return { text: `${h.summary.fallback_active} on fallback`, tone: "warn" }
  return { text: `${h.summary.failing} feed issue${h.summary.failing > 1 ? "s" : ""}`, tone: "fail" }
}

function Header({ onHealth, health }: { onHealth: () => void; health: HealthPayload | null }) {
  const pathname = usePathname()
  const { rates, lastUpdated } = useMarket()
  const [menu, setMenu] = useState(false)
  const [dark, setDark] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState("")
  const matches = rates.filter((r) => `${r.name} ${r.symbol}`.toLowerCase().includes(query.toLowerCase())).slice(0, 8)
  const toggleDark = () => {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle("dark", next)
  }
  const status = statusText(health)
  return (
    <header className="site-header">
      <div className="header-main wrap">
        <Link href="/" className="brand">
          <span className="brand-icon"><Activity size={19} /></span>
          <span>Market<span className="brand-accent">Pulse</span></span>
        </Link>
        <nav className={`primary-nav ${menu ? "nav-open" : ""}`} aria-label="Main navigation">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} className={pathname === item.href ? "active" : ""} onClick={() => setMenu(false)}>{item.label}</Link>
          ))}
          <Link href="/calculators" className={pathname === "/calculators" ? "active" : ""} onClick={() => setMenu(false)}>Calculators</Link>
          <Link href="/embed" className={pathname === "/embed" ? "active" : ""} onClick={() => setMenu(false)}>Embed</Link>
        </nav>
        <div className="header-actions">
          <button className="icon-btn" aria-label="Search markets" onClick={() => setSearchOpen(true)}><Search size={18} /></button>
          <button className="icon-btn" aria-label="Toggle dark mode" onClick={toggleDark}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="status-trigger" onClick={onHealth} aria-label="Open data feed status">
            <span className={`live-dot ${status.tone}`} /> <span className="status-full">{status.text}</span>
          </button>
          <button className="icon-btn mobile-menu" aria-label="Toggle navigation" onClick={() => setMenu(!menu)}>{menu ? <X size={19} /> : <Menu size={19} />}</button>
        </div>
        <div className="header-time"><Clock3 size={13} /> Updated {pktTime(lastUpdated)}</div>
      </div>
      {searchOpen && (
        <div className="modal-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="search-modal" onClick={(e) => e.stopPropagation()}>
            <div className="search-field">
              <Search size={17} />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search markets, symbols..." aria-label="Search markets" />
              <button className="icon-btn" onClick={() => setSearchOpen(false)} aria-label="Close search"><X size={17} /></button>
            </div>
            <div className="search-results">
              {matches.length ? (
                matches.map((r) => (
                  <Link href={`/${categoryToSlug[r.category]}`} key={r.id} onClick={() => setSearchOpen(false)}>
                    <span><b>{r.symbol}</b><small>{r.name}</small></span>
                    <b>{displayValue(r)}</b>
                  </Link>
                ))
              ) : (
                <p className="muted">No markets found</p>
              )}
            </div>
            <div className="search-hint">MarketPulse search · live rates</div>
          </div>
        </div>
      )}
    </header>
  )
}

// ----------------------------------------------------------------------------
// Cards, charts, tables
// ----------------------------------------------------------------------------
function SummaryCard({ rate, icon, label }: { rate?: MarketRate; icon: React.ReactNode; label?: string }) {
  if (!rate) return <article className="summary-card"><div className="summary-value muted">—</div><div className="card-updated">Awaiting first sync</div></article>
  const field = rate.market_scope === "international" ? "price_usd" : "price_pkr"
  return (
    <article className="summary-card">
      <div className="summary-top">
        <span className={`asset-icon ${rate.category}`}>{icon}</span>
        <span className="asset-meta"><b>{label ?? rate.name}</b><small>{rate.symbol} · {unitLabel[rate.unit] ?? rate.unit}</small></span>
      </div>
      <div className="summary-value">{displayValue(rate)}</div>
      <div className="summary-bottom">
        <Change value={rate.change_percent} percent />
        <span className="summary-absolute">{rate.change_value > 0 ? "+" : ""}{fmt(rate.change_value)} {changeUnit(rate) === "pts" ? "pts" : ""}</span>
        <Sparkline id={rate.id} field={field} up={rate.change_percent >= 0} />
      </div>
      <div className="card-updated" title={rate.source_name}>{rate.is_fallback ? "⚠ Fallback · " : ""}{rate.source_name} · <Ago iso={rate.updated_at} /></div>
    </article>
  )
}

function PerformanceChart({ initial = "gold-intl-oz", large = false }: { initial?: string; large?: boolean }) {
  const [assetId, setAssetId] = useState(initial)
  const [days, setDays] = useState(7)
  const asset = CHART_ASSETS.find((a) => a.id === assetId) ?? CHART_ASSETS[0]
  const points = useHistory(asset.id, days)
  const { byId } = useMarket()
  const data = useMemo(
    () =>
      (points ?? [])
        .map((p) => ({ t: Date.parse(p.t), value: p[asset.field] }))
        .filter((p): p is { t: number; value: number } => p.value != null && Number.isFinite(p.t)),
    [points, asset.field],
  )
  const live = byId.get(asset.id)
  const current = live ? (asset.field === "price_usd" ? live.price_usd : asset.id.includes("-pkr-") ? live.sell_price : live.price_pkr) : data.at(-1)?.value
  const first = data[0]?.value
  const delta = current != null && first != null ? current - first : 0
  const down = delta < 0
  const color = down ? "#dc2626" : asset.color
  // Show clock time when the collected history is short, otherwise every tick would read the same date.
  const spanMs = data.length > 1 ? data[data.length - 1].t - data[0].t : 0
  const showTime = spanMs <= 2 * 86_400_000
  const tickFmt = (t: number) =>
    new Date(t).toLocaleString("en-GB", {
      timeZone: "Asia/Karachi",
      day: "numeric",
      month: "short",
      ...(showTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    })
  return (
    <section className={`panel chart-panel ${large ? "chart-large" : ""}`}>
      <div className="panel-heading">
        <div><p className="eyebrow">MARKET PERFORMANCE</p><h2>{asset.label} <span className="muted">· {days} days</span></h2></div>
        <div className="chart-controls">
          <select value={asset.id} onChange={(e) => setAssetId(e.target.value)} aria-label="Choose chart market">
            {CHART_ASSETS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
          <div className="segmented">
            {[7, 30].map((d) => <button key={d} className={days === d ? "selected" : ""} onClick={() => setDays(d)}>{d}D</button>)}
          </div>
        </div>
      </div>
      <div className="chart-price"><strong>{asset.prefix}{fmt(current ?? null, 2)}</strong>{data.length > 1 && <Change value={delta} />}</div>
      <div className="chart-wrap">
        {points === null ? (
          <div className="empty-state">Loading history…</div>
        ) : data.length < 2 ? (
          <div className="empty-state">Collecting history — trend lines fill in as the sync worker records snapshots (every 15 min).</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
              <defs>
                <linearGradient id={`fill-${asset.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.15} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} axisLine={false} tickLine={false} tick={{ fill: "#8490a2", fontSize: 11 }} tickFormatter={tickFmt} minTickGap={28} />
              <YAxis domain={["auto", "auto"]} axisLine={false} tickLine={false} tick={{ fill: "#8490a2", fontSize: 10 }} tickFormatter={(v) => Number(v).toLocaleString()} width={70} />
              <Tooltip
                contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--ink)" }}
                labelFormatter={(t) => pktDateTime(new Date(Number(t)).toISOString())}
                formatter={(v) => [`${asset.prefix}${Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}`, asset.label]}
                labelStyle={{ color: "var(--muted)" }}
              />
              <Area type="linear" dataKey="value" stroke={color} strokeWidth={2.2} fill={`url(#fill-${asset.id})`} dot={data.length <= 40 ? { r: 2, strokeWidth: 0, fill: color } : false} activeDot={{ r: 4, strokeWidth: 0 }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="chart-foot">
        <span><i className="legend-dot" style={{ backgroundColor: color }} />{data.length} data points · Supabase rate_history</span>
        <span>Last updated {pktTime(live?.updated_at)}</span>
      </div>
    </section>
  )
}

function RatesTable({ category }: { category: Category }) {
  const { inCategory } = useMarket()
  const [query, setQuery] = useState("")
  const [sortAsc, setSortAsc] = useState<boolean | null>(null)
  const data = inCategory(category)
    .filter((r) => `${r.name} ${r.symbol}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (sortAsc == null ? 0 : (sortAsc ? 1 : -1) * ((headlineValue(a) ?? 0) - (headlineValue(b) ?? 0))))
  return (
    <div className="panel table-panel">
      <div className="panel-heading">
        <div><p className="eyebrow">MARKET DATA</p><h2>All {category === "currency" ? "currency" : category} rates</h2></div>
        <label className="table-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Filter rates" /></label>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>ASSET</th>
              <th><button onClick={() => setSortAsc(!sortAsc)} className="th-button">PRICE <ChevronDown size={13} /></button></th>
              <th>BUY</th><th>SELL</th><th>PKR EQUIV.</th><th>24H CHANGE</th><th>SOURCE</th><th>UPDATED</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.id}>
                <td><div className="table-asset"><span className={`table-symbol ${r.category}`}>{r.symbol.slice(0, 3)}</span><span><b>{r.name}</b><small>{r.symbol} · {unitLabel[r.unit] ?? r.unit}</small></span></div></td>
                <td className="numeric">{displayValue(r)}</td>
                <td className="numeric">{r.buy_price != null ? pkr(r.buy_price) : "—"}</td>
                <td className="numeric">{r.sell_price != null ? pkr(r.sell_price) : "—"}</td>
                <td className="numeric">{r.market_scope === "international" ? pkr(r.price_pkr) : "—"}</td>
                <td><Change value={r.change_percent} percent /></td>
                <td className="muted" title={r.source_name}>{r.is_fallback ? "⚠ " : ""}{r.source_name}</td>
                <td className="muted">{pktTime(r.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.length && <div className="empty-state">No rates yet — waiting for the first sync.</div>}
      <div className="table-caption">24h change measured against the Supabase snapshot ~24 hours earlier (PSX: previous close; fuel: previous notified price).</div>
    </div>
  )
}

function MetalsBoard() {
  const { byId } = useMarket()
  const intl = ["gold-intl-oz", "gold-intl-gram", "silver-intl-oz", "silver-intl-gram"].map((id) => byId.get(id)).filter(Boolean) as MarketRate[]
  const karats = [24, 22, 21, 18]
  const g24 = byId.get("gold-24k-tola")
  const silverTola = byId.get("silver-tola")
  const silver10 = byId.get("silver-10g")
  return (
    <section className="panel metals-panel">
      <div className="panel-heading">
        <div><p className="eyebrow">PRECIOUS METALS</p><h2>International vs Pakistan — gold & silver</h2></div>
        <Link className="text-link" href="/gold">Full metals board <ArrowRight size={15} /></Link>
      </div>
      <div className="metals-grid">
        <div className="metal-intl">
          <div className="subhead"><span>INTERNATIONAL SPOT (USD)</span><SourceTag rate={intl[0]} /></div>
          {intl.map((r) => (
            <div className="metal-row" key={r.id}>
              <span className={`metal-mark ${r.category}`}>{r.category === "silver" ? "Ag" : "Au"}</span>
              <span className="metal-name"><b>{r.category === "gold" ? "Gold" : "Silver"}</b><small>{r.symbol.split("/").slice(0, 2).join("/")} · {unitLabel[r.unit]} · ≈ {pkr(r.price_pkr)}</small></span>
              <span className="metal-price">{usd(r.price_usd)}</span>
              <Change value={r.change_percent} percent />
            </div>
          ))}
        </div>
        <div className="metal-local">
          <div className="subhead"><span>PAKISTAN SARAFA MARKET (PKR)</span><SourceTag rate={g24} /></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>PURITY</th><th>PER TOLA</th><th>PER 10 GRAMS</th><th>CHANGE</th></tr></thead>
              <tbody>
                {karats.map((k) => {
                  const tola = byId.get(`gold-${k}k-tola`)
                  const ten = byId.get(`gold-${k}k-10g`)
                  return (
                    <tr key={k}>
                      <td><b>{k} Karat</b></td>
                      <td className="numeric">{pkr(tola?.price_pkr, 0)}</td>
                      <td className="numeric">{pkr(ten?.price_pkr, 0)}</td>
                      <td>{tola ? <Change value={tola.change_percent} percent /> : "—"}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="silver-rates">
            <span>Silver <small>per tola · per 10g {pkr(silver10?.price_pkr, 0)}</small></span>
            <b>{pkr(silverTola?.price_pkr, 0)}</b>
            <Change value={silverTola?.change_percent ?? 0} percent />
          </div>
        </div>
      </div>
      <div className="panel-note">
        <ShieldCheck size={14} /> Sarafa source: {g24?.source_name ?? "—"} · 1 tola = {GRAMS_PER_TOLA} g · 1 troy oz = {GRAMS_PER_TROY_OUNCE.toFixed(4)} g · Updated {pktDateTime(g24?.updated_at)}
      </div>
    </section>
  )
}

function CurrencyTable() {
  const { byId } = useMarket()
  const [search, setSearch] = useState("")
  const rows = CURRENCIES.map((code) => ({ code, ib: byId.get(`${code.toLowerCase()}-pkr-interbank`), open: byId.get(`${code.toLowerCase()}-pkr-open`) }))
    .filter((r) => r.ib || r.open)
    .filter((r) => `${r.code} ${r.ib?.name ?? ""}`.toLowerCase().includes(search.toLowerCase()))
  return (
    <section className="panel table-panel">
      <div className="panel-heading">
        <div><p className="eyebrow">FOREIGN EXCHANGE</p><h2>PKR exchange rates — interbank & open market</h2></div>
        <label className="table-search"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find currency" aria-label="Search currencies" /></label>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>CURRENCY</th><th>INTERBANK BUY</th><th>INTERBANK SELL</th><th>OPEN MARKET BUY</th><th>OPEN MARKET SELL</th><th>CHANGE (OPEN)</th></tr></thead>
          <tbody>
            {rows.map(({ code, ib, open }) => (
              <tr key={code}>
                <td><div className="table-asset"><span className="currency-code">{code}</span><span><b>{(ib ?? open)!.name.replace(/ \(.*\)$/, "")}</b><small>{code}/PKR</small></span></div></td>
                <td className="numeric">{pkr(ib?.buy_price, 2)}</td>
                <td className="numeric">{pkr(ib?.sell_price, 2)}</td>
                <td className="numeric">{pkr(open?.buy_price, 2)}</td>
                <td className="numeric">{pkr(open?.sell_price, 2)}</td>
                <td>{open ? <Change value={open.change_percent} percent /> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-caption">
        Interbank: {byId.get("usd-pkr-interbank")?.source_name ?? "—"} · Open market: {byId.get("usd-pkr-open")?.source_name ?? "—"} · Indicative, not for trading
      </div>
    </section>
  )
}

// ----------------------------------------------------------------------------
// Calculators
// ----------------------------------------------------------------------------
const WEIGHT_TO_GRAMS: Record<string, number> = { tola: GRAMS_PER_TOLA, gram: 1, "10g": 10, oz: GRAMS_PER_TROY_OUNCE }

function GoldCalculator() {
  const { byId } = useMarket()
  const [metal, setMetal] = useState<"gold" | "silver">("gold")
  const [weight, setWeight] = useState("1")
  const [purity, setPurity] = useState(24)
  const [unit, setUnit] = useState("tola")
  const perTola = metal === "gold" ? byId.get(`gold-${purity}k-tola`)?.price_pkr ?? 0 : byId.get("silver-tola")?.price_pkr ?? 0
  const grams = Number(weight || 0) * WEIGHT_TO_GRAMS[unit]
  const value = (perTola * grams) / GRAMS_PER_TOLA
  const intlOz = byId.get(`${metal}-intl-oz`)
  const usdPkr = byId.get("usd-pkr-interbank")
  const parity = intlOz?.price_usd && usdPkr?.sell_price ? (intlOz.price_usd / GRAMS_PER_TROY_OUNCE) * grams * usdPkr.sell_price * (metal === "gold" ? purity / 24 : 1) : null
  return (
    <section className="panel calculator-panel">
      <div className="panel-heading"><div><p className="eyebrow">LIVE TOOL</p><h2>{metal === "gold" ? "Gold" : "Silver"} purity & weight calculator</h2></div><Coins size={19} className="muted" /></div>
      <div className="calc-fields">
        <label>METAL<select value={metal} onChange={(e) => setMetal(e.target.value as "gold" | "silver")}><option value="gold">Gold</option><option value="silver">Silver</option></select></label>
        <label>WEIGHT<input type="number" min="0" step="any" value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Weight" /></label>
        <label>UNIT<select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Weight unit"><option value="tola">Tola</option><option value="gram">Gram</option><option value="10g">10 Grams</option><option value="oz">Troy Ounce</option></select></label>
        {metal === "gold" && (
          <label>PURITY<select value={purity} onChange={(e) => setPurity(Number(e.target.value))} aria-label="Gold purity">{[24, 22, 21, 18].map((p) => <option key={p} value={p}>{p}K</option>)}</select></label>
        )}
      </div>
      <div className="calc-result"><span>ESTIMATED VALUE <small>Live Sarafa rate · {fmt(grams, 3)} g</small></span><b>{pkr(value, 0)}</b></div>
      <div className="calc-foot">
        Reference: {pkr(perTola, 0)} / tola{metal === "gold" ? ` (${purity}K)` : ""} · Intl parity {pkr(parity, 0)} · 1 tola = {GRAMS_PER_TOLA} g
      </div>
    </section>
  )
}

function CurrencyConverter() {
  const { byId } = useMarket()
  const [amount, setAmount] = useState("100")
  const [from, setFrom] = useState("USD")
  const [to, setTo] = useState("PKR")
  const [basis, setBasis] = useState<"interbank" | "open">("open")
  const pkrPer = (code: string) => {
    if (code === "PKR") return 1
    const r = byId.get(`${code.toLowerCase()}-pkr-${basis}`)
    return r?.buy_price && r?.sell_price ? (r.buy_price + r.sell_price) / 2 : null
  }
  const a = pkrPer(from)
  const b = pkrPer(to)
  const value = a && b ? (Number(amount || 0) * a) / b : null
  const options = ["PKR", ...CURRENCIES]
  return (
    <section className="panel calculator-panel">
      <div className="panel-heading"><div><p className="eyebrow">LIVE TOOL</p><h2>Multi-currency converter</h2></div><ArrowLeftRight size={19} className="muted" /></div>
      <div className="convert-fields">
        <label>AMOUNT<input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" /></label>
        <label>FROM<select value={from} onChange={(e) => setFrom(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>
        <button className="swap-btn" aria-label="Swap currencies" onClick={() => { setFrom(to); setTo(from) }}><ArrowLeftRight size={16} /></button>
        <label>TO<select value={to} onChange={(e) => setTo(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>
      </div>
      <div className="calc-fields" style={{ marginTop: 10 }}>
        <label>RATE BASIS<select value={basis} onChange={(e) => setBasis(e.target.value as "interbank" | "open")}><option value="open">Open market (mid)</option><option value="interbank">Interbank (mid)</option></select></label>
      </div>
      <div className="calc-result"><span>CONVERTED AMOUNT <small>{basis === "open" ? "Open-market" : "Interbank"} mid rate</small></span><b>{value == null ? "—" : `${to} ${fmt(value, 2)}`}</b></div>
      <div className="calc-foot">1 {from} = {a && b ? `${fmt(a / b, 4)} ${to}` : "—"}</div>
    </section>
  )
}

// ----------------------------------------------------------------------------
// Health drawer
// ----------------------------------------------------------------------------
function HealthDrawer({ open, onClose, health, reload }: { open: boolean; onClose: () => void; health: HealthPayload | null; reload: () => void }) {
  useEffect(() => {
    if (open) reload()
  }, [open, reload])
  if (!open) return null
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="health-drawer" onClick={(e) => e.stopPropagation()} aria-label="System health status">
        <div className="drawer-heading">
          <div><p className="eyebrow">SYSTEM STATUS · {health?.storage === "supabase" ? "SUPABASE" : "IN-MEMORY"}</p><h2>Data feeds</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close status drawer"><X size={18} /></button>
        </div>
        <div className="health-summary">
          <span className="health-icon"><Activity size={18} /></span>
          <div>
            <b>{health ? `${health.summary.healthy} of ${health.summary.total} feeds healthy` : "Loading…"}</b>
            <small>{health ? `${health.summary.fallback_active} using fallback · checked ${pktTime(health.checked_at)}` : ""}</small>
          </div>
        </div>
        {health?.jobs.map((j) => {
          const tone = j.last_status === "failed" || j.stale ? "fail" : j.fallback_active ? "warn" : j.last_status === "never_run" ? "warn" : "ok"
          return (
            <div className="feed-row" key={j.job_name}>
              <span className={`feed-indicator ${tone}`} />
              <div>
                <b>{j.label}</b>
                <small>
                  {j.last_source ?? "no source yet"} · last run {timeAgo(j.last_run_at)} · last success {timeAgo(j.last_success_at)} · {j.tier === "fast" ? "every 15 min" : "daily"}
                </small>
                {j.last_error && <small className="feed-error" title={j.last_error}>{j.last_error.slice(0, 160)}{j.last_error.length > 160 ? "…" : ""}</small>}
              </div>
              <span className={`feed-state ${tone}`}>
                {j.last_status === "never_run" ? "Pending" : j.stale ? "Stale" : j.last_status === "failed" ? "Failed" : j.fallback_active ? "Fallback" : "Primary"}
              </span>
            </div>
          )
        })}
        <p className="drawer-note">Each feed tries its primary source first, then secondary sources, then a formula/static fallback. Values failing sanity checks (≤0, null, &gt;30% spike) are rejected. JSON: <a href="/api/health/scrapers" target="_blank" rel="noreferrer">/api/health/scrapers</a></p>
      </aside>
    </div>
  )
}

// ----------------------------------------------------------------------------
// Pages
// ----------------------------------------------------------------------------
function IntroMeta() {
  const { lastUpdated, refresh } = useMarket()
  const [spinning, setSpinning] = useState(false)
  return (
    <div className="intro-meta">
      <span>Last sync · <b>{pktDateTime(lastUpdated)}</b></span>
      <button className="refresh-btn" onClick={async () => { setSpinning(true); await refresh(); setTimeout(() => setSpinning(false), 600) }}>
        <RefreshCw size={15} className={spinning ? "spin" : ""} />{spinning ? "Refreshing" : "Refresh"}
      </button>
    </div>
  )
}

function MarketHours() {
  const [open, setOpen] = useState<boolean | null>(null)
  useEffect(() => {
    const tick = () => setOpen(psxOpen())
    tick()
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [])
  return (
    <section className="panel market-hours">
      <div className="panel-heading"><div><p className="eyebrow">MARKET STATUS</p><h2>Trading hours</h2></div><span className="open-badge"><i /> PSX {open == null ? "…" : open ? "Open" : "Closed"}</span></div>
      <div className="hours-row"><span>Pakistan Stock Exchange</span><b>09:30 – 15:30 PKT</b></div>
      <div className="hours-row"><span>International metals</span><b>24 hours · weekdays</b></div>
      <div className="hours-row"><span>Forex market</span><b>24 hours · weekdays</b></div>
      <div className="hours-row"><span>Crypto</span><b>24/7</b></div>
      <div className="hours-foot"><Clock3 size={14} /> Times shown in Pakistan Standard Time</div>
    </section>
  )
}

function Overview() {
  const { byId, inCategory, loading, error } = useMarket()
  const kse = byId.get("kse100")
  return (
    <main className="wrap page-main">
      <div className="page-intro">
        <div>
          <div className="kicker"><span className="demo-pill live">LIVE DATA</span><span><span className="live-dot" /> Auto-refreshing</span></div>
          <h1>Market Overview</h1>
          <p>International and Pakistan market rates — gold, silver, PKR, fuel, crypto and the PSX — in one place.</p>
        </div>
        <IntroMeta />
      </div>
      {error && <div className="panel-note"><AlertTriangle size={14} /> Could not refresh rates: {error}</div>}
      {loading && <div className="panel-note">Loading live rates…</div>}
      <div className="summary-grid">
        <SummaryCard rate={byId.get("gold-intl-oz")} icon={<Coins size={17} />} label="Intl Gold (oz)" />
        <SummaryCard rate={byId.get("gold-24k-tola")} icon={<Coins size={17} />} label="Gold 24K / Tola" />
        <SummaryCard rate={byId.get("usd-pkr-interbank")} icon={<DollarSign size={17} />} label="USD / PKR" />
        <SummaryCard rate={byId.get("petrol-super")} icon={<Fuel size={17} />} label="Petrol (Super)" />
        <SummaryCard rate={byId.get("btc")} icon={<Bitcoin size={17} />} label="Bitcoin" />
        <SummaryCard rate={kse} icon={<BarChart3 size={17} />} label="KSE-100" />
      </div>
      <MetalsBoard />
      <div className="content-grid">
        <PerformanceChart />
        <div className="side-stack"><MarketHours /><GoldCalculator /></div>
      </div>
      <CurrencyTable />
      <div className="dual-panels">
        <section className="panel mini-market">
          <div className="panel-heading"><div><p className="eyebrow">ENERGY · PAKISTAN</p><h2>Petroleum prices</h2></div><Link href="/petroleum" className="text-link">All products <ArrowRight size={14} /></Link></div>
          {inCategory("petroleum").map((r) => (
            <div className="compact-row" key={r.id}>
              <span><b>{r.name}</b><small>{r.is_fallback ? "⚠ " : ""}{r.source_name}</small></span>
              <strong>{pkr(r.price_pkr, 2)}<small>/ litre</small></strong>
              <Change value={r.change_percent} percent />
            </div>
          ))}
        </section>
        <section className="panel mini-market">
          <div className="panel-heading"><div><p className="eyebrow">DIGITAL ASSETS</p><h2>Crypto market</h2></div><Link href="/crypto" className="text-link">All crypto <ArrowRight size={14} /></Link></div>
          {inCategory("crypto").map((r) => (
            <div className="compact-row" key={r.id}>
              <span><b>{r.name}</b><small>{r.symbol} · {pkr(r.price_pkr, 0)}</small></span>
              <strong>{usd(r.price_usd, r.symbol === "USDT" ? 4 : 2)}</strong>
              <Change value={r.change_percent} percent />
            </div>
          ))}
        </section>
      </div>
      <section className="panel stocks-panel">
        <div className="panel-heading"><div><p className="eyebrow">PAKISTAN STOCK EXCHANGE</p><h2>KSE-100 Index</h2></div><Link href="/stocks" className="text-link">Market details <ArrowRight size={14} /></Link></div>
        <div className="stock-summary">
          <div><strong>{fmt(kse?.price_pkr ?? null)}</strong><span>index points</span></div>
          {kse && <Change value={kse.change_value} unit="pts" />}
          {kse && <Change value={kse.change_percent} percent />}
          <small>{kse?.source_name} · {pktDateTime(kse?.updated_at)}</small>
        </div>
        <PerformanceChart initial="kse100" />
      </section>
      <div className="dual-panels"><GoldCalculator /><CurrencyConverter /></div>
      <Disclaimer />
    </main>
  )
}

const pageInfo: Record<string, { title: string; eyebrow: string; description: string; chart: string }> = {
  gold: { title: "Gold rates", eyebrow: "PRECIOUS METALS", description: "International spot gold (USD/oz, USD/g) and Pakistan Sarafa 24K/22K/21K/18K per tola and per 10 grams.", chart: "gold-intl-oz" },
  silver: { title: "Silver rates", eyebrow: "PRECIOUS METALS", description: "International silver spot (XAG/USD) and Pakistan silver per tola and per 10 grams.", chart: "silver-intl-oz" },
  currencies: { title: "Currency exchange", eyebrow: "FOREIGN EXCHANGE", description: "USD, EUR, GBP, SAR and AED against PKR — interbank and open-market buy/sell.", chart: "usd-pkr-interbank" },
  petroleum: { title: "Petroleum prices", eyebrow: "ENERGY MARKETS", description: "Notified petrol, high-speed diesel, kerosene and light diesel oil prices in Pakistan (PKR/litre).", chart: "petrol-super" },
  crypto: { title: "Cryptocurrency", eyebrow: "DIGITAL ASSETS", description: "Bitcoin, Ethereum and Tether in USD with live PKR equivalents.", chart: "btc" },
  stocks: { title: "Pakistan Stock Exchange", eyebrow: "EQUITIES", description: "KSE-100 index value with daily point and percentage change from the PSX Data Portal.", chart: "kse100" },
}

function CategoryPage({ slug }: { slug: string }) {
  const info = pageInfo[slug] ?? pageInfo.gold
  const category = slugToCategory[slug] ?? "gold"
  const { inCategory } = useMarket()
  const data = inCategory(category)
  return (
    <main className="wrap page-main">
      <div className="page-intro">
        <div>
          <div className="kicker"><span className="demo-pill live">LIVE DATA</span><span>{info.eyebrow}</span></div>
          <h1>{info.title}</h1>
          <p>{info.description}</p>
        </div>
        <IntroMeta />
      </div>
      <div className="category-stats">
        {data.slice(0, 3).map((r) => <SummaryCard key={r.id} rate={r} icon={<Activity size={17} />} />)}
      </div>
      {slug === "gold" || slug === "silver" ? <MetalsBoard /> : null}
      {slug === "currencies" ? <CurrencyTable /> : null}
      <PerformanceChart initial={info.chart} large />
      <RatesTable category={category} />
      {slug === "currencies" ? <CurrencyConverter /> : slug === "gold" || slug === "silver" ? <GoldCalculator /> : null}
      {slug === "petroleum" && (
        <section className="panel info-panel"><h2>Price revision information</h2><p>Fuel prices are notified by the Government of Pakistan (typically fortnightly). The pipeline scrapes local fuel trackers and falls back to a static notified-price config when every source is unreachable; 24h change shows the move vs the previously notified price.</p></section>
      )}
      {slug === "crypto" && (
        <section className="panel info-panel"><h2>About digital asset pricing</h2><p>USD prices come from CoinGecko (fallback: Binance public market data). PKR values are converted with the live interbank USD/PKR mid-rate.</p></section>
      )}
      <Disclaimer />
    </main>
  )
}

function CalculatorsPage() {
  return (
    <main className="wrap page-main">
      <div className="page-intro"><div><div className="kicker"><span className="demo-pill live">LIVE DATA</span><span>TOOLS</span></div><h1>Financial calculators</h1><p>Estimates using the latest synced Sarafa and exchange rates.</p></div><IntroMeta /></div>
      <div className="calculator-page-grid"><GoldCalculator /><CurrencyConverter /></div>
      <PerformanceChart initial="gold-24k-tola" large />
      <p className="calculator-disclaimer">Calculations are estimates based on indicative market rates and should not be used as the sole basis for financial decisions.</p>
    </main>
  )
}

function EmbedPage() {
  const [theme, setTheme] = useState<"dark" | "light">("dark")
  const [height, setHeight] = useState(44)
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState("https://your-deployment.vercel.app")
  useEffect(() => setOrigin(window.location.origin), [])
  const code = `<iframe src="${origin}/widget/ticker?theme=${theme}" width="100%" height="${height}" style="border:0;overflow:hidden;display:block" scrolling="no" loading="lazy" title="Live Market Rates Ticker"></iframe>`
  return (
    <main className="wrap page-main">
      <div className="page-intro"><div><div className="kicker"><span className="demo-pill live">LIVE DATA</span><span>WIDGETS</span></div><h1>Embed the market ticker</h1><p>Add a Reuters-style live rates strip to any news site with one iframe snippet.</p></div></div>
      <div className="embed-layout">
        <div className="embed-preview panel">
          <div className="panel-heading"><div><p className="eyebrow">LIVE PREVIEW</p><h2>/widget/ticker</h2></div><span className="source-tag">IFRAME</span></div>
          <div className="preview-frame" style={{ height }}>
            <iframe key={theme} src={`/widget/ticker?theme=${theme}`} width="100%" height={height} style={{ border: 0, display: "block" }} title="Ticker preview" />
          </div>
          <div className="embed-controls">
            <label>THEME<select value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light")}><option value="dark">Dark</option><option value="light">Light</option></select></label>
            <label>HEIGHT<select value={height} onChange={(e) => setHeight(Number(e.target.value))}><option value={40}>40 px</option><option value={44}>44 px</option><option value={48}>48 px</option></select></label>
          </div>
        </div>
        <div className="embed-code panel">
          <p className="eyebrow">INSTALL WIDGET</p>
          <h2>Copy embed code</h2>
          <p>Paste this snippet into your site&apos;s HTML where the ticker should appear (e.g. right below the masthead).</p>
          <pre>{code}</pre>
          <button className="primary-btn" onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800) }}>
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy embed code"}
          </button>
          <small>Options: <code>?theme=dark|light</code>, <code>&amp;speed=60</code> (seconds per loop). Data refreshes every 60 s. JSON feed: <code>/api/ticker</code>.</small>
        </div>
      </div>
      <Disclaimer />
    </main>
  )
}

function Disclaimer() {
  return (
    <footer className="disclaimer">
      <span>MarketPulse</span>
      <p>Market information is aggregated automatically from public sources for informational purposes only and does not constitute financial or investment advice. Sarafa and open-market rates are indicative and may vary by city and dealer.</p>
    </footer>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div><Link href="/" className="brand"><span className="brand-icon"><Activity size={17} /></span><span>Market<span className="brand-accent">Pulse</span></span></Link><p>Live international & Pakistan market rates.</p></div>
        <div><b>Markets</b><Link href="/gold">Gold & silver</Link><Link href="/currencies">Currencies</Link><Link href="/petroleum">Petroleum</Link><Link href="/crypto">Crypto</Link><Link href="/stocks">PSX KSE-100</Link></div>
        <div><b>Developers</b><Link href="/embed">Embeddable ticker</Link><a href="/api/rates/all">REST API · /api/rates/all</a><a href="/api/ticker">Ticker JSON</a><a href="/api/health/scrapers">Pipeline health</a></div>
        <div><b>About the data</b><p>ETL pipeline with primary + fallback sources, stored in Supabase PostgreSQL and refreshed every 15 minutes.</p><small>© {new Date().getFullYear()} MarketPulse · Alchemist Digital Solution</small></div>
      </div>
    </footer>
  )
}

function Shell({ initialTicker }: { initialTicker: TickerItem[] }) {
  const pathname = usePathname()
  const [healthOpen, setHealthOpen] = useState(false)
  const { health, reload } = useHealth()
  const slug = pathname.split("/").filter(Boolean)[0] ?? ""
  return (
    <div className="app-shell">
      <Header onHealth={() => setHealthOpen(true)} health={health} />
      <TickerStrip initial={initialTicker} />
      {slug === "" ? <Overview /> : slug === "embed" ? <EmbedPage /> : slug === "calculators" ? <CalculatorsPage /> : <CategoryPage slug={slug} />}
      <SiteFooter />
      <HealthDrawer open={healthOpen} onClose={() => setHealthOpen(false)} health={health} reload={reload} />
    </div>
  )
}

export default function MarketPulse({ initialRates = [], initialTicker = [] }: { initialRates?: MarketRate[]; initialTicker?: TickerItem[] }) {
  return (
    <MarketDataProvider initialRates={initialRates}>
      <Shell initialTicker={initialTicker} />
    </MarketDataProvider>
  )
}
