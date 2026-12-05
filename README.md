# Live Financial Rates Hub — MarketPulse

Production-grade **financial data aggregation engine + REST API + market rates portal** for Pakistan and international markets, with an **embeddable Reuters/Bloomberg-style scrolling ticker**.

Built with **Next.js 16 (App Router) · TypeScript · Tailwind CSS · Recharts · Supabase (PostgreSQL) · cheerio**.

> **Live deployment:** https://live-financial-rates-hub-alchemistd.vercel.app  ·  **Ticker widget:** https://live-financial-rates-hub-alchemistd.vercel.app/widget/ticker?theme=dark

| Category | International | Pakistan |
|---|---|---|
| **Gold** | XAU/USD per troy ounce & per gram | Sarafa 24K / 22K / 21K / 18K per **Tola (11.664 g)** and per **10 g** |
| **Silver** | XAG/USD per troy ounce & per gram | Silver per Tola & per 10 g |
| **Currency (PKR)** | — | USD, EUR, GBP, SAR, AED — **Interbank** and **Open Market** buy/sell |
| **Petroleum** | — | Petrol (Super), High-Speed Diesel, Kerosene, Light Diesel Oil (PKR/litre) |
| **Crypto** | BTC, ETH, USDT in USD | auto-converted to PKR with the live USD/PKR rate |
| **Stock index** | — | PSX **KSE-100** value + daily point / % change |

---

## 1. System architecture

```mermaid
flowchart LR
  subgraph Triggers
    GH[GitHub Actions<br/>every 15 min + 2×/day]
    VC[Vercel Cron<br/>daily]
    MAN[Manual<br/>POST /api/cron/sync]
  end

  subgraph Engine["ETL engine (Next.js route handler · Node runtime)"]
    S0[Stage 0<br/>PKR interbank FX]
    S1[Stage 1<br/>Open-market FX · Intl gold/silver<br/>Crypto · PSX · Petroleum]
    S2[Stage 2<br/>Sarafa gold & silver]
    V{{Sanity validation<br/>≤0 / null / NaN / >30% spike<br/>buy≤sell · parity cross-checks}}
    C[24h change vs<br/>DB snapshot]
  end

  subgraph DB["Supabase PostgreSQL"]
    LR[(latest_rates<br/>upsert)]
    RH[(rate_history<br/>time-series)]
    SL[(scraper_logs)]
  end

  subgraph API["REST API (CORS *, CDN-cached)"]
    A1[/api/rates/all/]
    A2[/api/rates/:category/]
    A3[/api/rates/history/:symbol/]
    A4[/api/ticker/]
    A5[/api/health/scrapers/]
  end

  subgraph UI["Portal & widget"]
    P[Market portal<br/>boards · charts · calculators · status drawer]
    W[/widget/ticker<br/>iframe embed/]
    EXT[External news sites]
  end

  GH & VC & MAN --> S0 --> S1 --> S2 --> V --> C --> LR & RH
  Engine --> SL
  LR & RH & SL --> API
  A1 & A3 & A5 --> P
  A4 --> W --> EXT
```

### ETL fallback flow (per job)

```mermaid
flowchart TD
  start([Job starts]) --> P[Primary source]
  P -->|ok| VAL{Validate all records<br/>+ cross-check}
  P -->|HTTP error / parse error| SEC[Secondary source]
  VAL -->|pass| OK[status = success]
  VAL -->|fail| SEC
  SEC -->|ok + valid| FB[status = fallback_used]
  SEC -->|fail| TER[Tertiary: formula / static config]
  TER -->|ok + valid| FB
  TER -->|fail| FAIL[status = failed<br/>keep previous DB values]
  OK & FB --> W[(upsert latest_rates<br/>insert rate_history)]
  OK & FB & FAIL --> L[(insert scraper_logs)]
```

### Data sources (primary → fallbacks)

| Job | Tier | Primary | Secondary | Last resort |
|---|---|---|---|---|
| `currency_interbank` | fast | Forex.com.pk interbank board (AED/SAR derived from USD via official peg if missing) | ExchangeRate-API (open.er-api.com) | Currency-API (jsDelivr) |
| `currency_open` | fast | Forex.com.pk open-market board | — | Derived: interbank mid + open-market spread |
| `gold_international` | fast | Gold-API.com (XAU) | Currency-API metals | CoinGecko PAXG (1 token = 1 oz gold) |
| `silver_international` | fast | Gold-API.com (XAG) | Currency-API metals | — |
| `crypto` | fast | CoinGecko | Binance public market data | — |
| `stock` | fast | PSX Data Portal `dps.psx.com.pk` | UrduPoint market strip | — |
| `gold_sarafa` | daily | GOLD.pk (Karachi Sarafa) | HamariWeb (APGJSA) | **Formula**: `XAU/USD ÷ 31.1035 × 11.664 × USD/PKR × (1 + premium)` × purity |
| `silver_sarafa` | daily | HamariWeb | UrduPoint | **Formula** (same, silver premium) |
| `petroleum` | daily | HamariWeb notified POL table | UrduPoint (petrol/diesel) + static | **Static config** (`lib/config.ts → PETROLEUM_STATIC`) |

**Validation rules** (`lib/etl/validation.ts`): every price must be a finite number > 0; buy ≤ sell; each record's primary value may not move > **30 %** vs the previous DB snapshot in one run; all expected records must be present. Extra cross-checks reject Sarafa gold deviating > 15 % (silver > 30 %) from international parity, open-market FX deviating > 5 % from interbank, and implausible fuel prices. A source that fails any rule is discarded and the next source is tried.

**24h change**: computed against the newest `rate_history` point that is ≥ 24 h old (until 24 h of history exists: the oldest point, i.e. "since tracking began"). PSX uses the official previous close and fuel the previously notified price when the source publishes them. USD-quoted instruments report change in USD, everything else in PKR.

---

## 2. Supabase SQL schema

Full, idempotent script: [`supabase/schema.sql`](supabase/schema.sql) (tables, indexes, RLS policies, RPC functions). Core tables:

```sql
create table public.latest_rates (
  id              text primary key,            -- e.g. 'gold-24k-tola', 'usd-pkr-open', 'btc'
  category        text not null check (category in ('gold','silver','currency','petroleum','crypto','stock')),
  market_scope    text not null check (market_scope in ('international','pakistan_interbank','pakistan_open','sarafa','pakistan')),
  symbol          text not null,
  name            text not null,
  purity_karat    smallint check (purity_karat in (18,21,22,24)),
  unit            text not null,                -- oz | gram | tola | 10g | litre | coin | points | PKR
  buy_price       numeric(20,6),
  sell_price      numeric(20,6),
  price_usd       numeric(20,6),
  price_pkr       numeric(20,6),
  change_value    numeric(20,6) not null default 0,
  change_percent  numeric(10,4) not null default 0,
  source_name     text not null,
  is_fallback     boolean not null default false,
  sort_order      integer not null default 0,
  updated_at      timestamptz not null default now()
);

create table public.rate_history (
  id           bigint generated always as identity primary key,
  rate_id      text not null references public.latest_rates(id) on delete cascade,
  price_usd    numeric(20,6),
  price_pkr    numeric(20,6),
  recorded_at  timestamptz not null default now()
);
create index rate_history_rate_time_idx on public.rate_history (rate_id, recorded_at desc);

create table public.scraper_logs (
  id               bigint generated always as identity primary key,
  job_name         text not null,
  status           text not null check (status in ('success','fallback_used','failed')),
  records_updated  integer not null default 0,
  source_used      text,
  error_message    text,
  execution_ms     integer not null default 0,
  ran_at           timestamptz not null default now()
);
```

RPC helpers: `rate_reference_24h()` (24h change reference), `rate_history_bucketed(rate_id, days, bucket_minutes)` (7/30-day chart series), `scraper_health()` (per-job status), `prune_old_history()` (retention: 120 days history, 30 days logs).
**RLS**: anon may only `SELECT`; writes happen server-side with the service-role key.

---

## 3. REST API

All endpoints return JSON, send `Access-Control-Allow-Origin: *`, answer `OPTIONS` preflights, and are CDN-cacheable (`s-maxage=60, stale-while-revalidate`).

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/rates/all` | All 6 categories grouped as `{ international: [...], pakistan: [...] }` with `last_updated` per category |
| GET | `/api/rates/[category]` | `gold`, `silver`, `currency`, `petroleum`, `crypto`, `stock` (aliases: `currencies`, `forex`, `fuel`, `psx`, `stocks`) |
| GET | `/api/rates/history/[symbol]?days=7` | Bucketed history (1–365 days). `symbol` = rate id (`gold-24k-tola`) or symbol (`XAU-USD`, `USD-PKR`, `BTC`, `KSE100`) |
| GET | `/api/ticker` | Lightweight ticker payload (label, display string, % change, direction) |
| GET | `/api/health/scrapers` | Pipeline health: last run, last success, source used, fallback/stale flags, 24h failures per job |
| POST | `/api/cron/sync?tier=fast\|daily\|all` | **Protected** manual refresh — `Authorization: Bearer <CRON_SECRET>` (GET also accepted for Vercel Cron) |

<details><summary>Example — <code>GET /api/rates/gold</code></summary>

```json
{
  "generated_at": "2026-12-03T14:43:40.102Z",
  "category": "gold",
  "last_updated": "2026-12-03T14:43:31.457Z",
  "international": [
    { "id": "gold-intl-oz", "symbol": "XAU/USD", "unit": "oz", "price_usd": 3765.85, "price_pkr": 1041257.55, "change_value": 8.96, "change_percent": 0.2385, "source_name": "Gold-API.com", "is_fallback": false, "...": "..." },
    { "id": "gold-intl-gram", "symbol": "XAU/USD/g", "unit": "gram", "price_usd": 121.07, "...": "..." }
  ],
  "pakistan": [
    { "id": "gold-24k-tola", "symbol": "24K", "purity_karat": 24, "unit": "tola", "price_pkr": 400500, "source_name": "GOLD.pk (Karachi Sarafa)", "...": "..." },
    { "id": "gold-24k-10g",  "symbol": "24K", "purity_karat": 24, "unit": "10g",  "price_pkr": 343364, "...": "..." },
    { "id": "gold-22k-tola", "symbol": "22K", "purity_karat": 22, "unit": "tola", "price_pkr": 367122, "...": "..." }
  ]
}
```
</details>

<details><summary>Example — <code>GET /api/ticker</code></summary>

```json
{
  "updated_at": "2026-12-03T14:43:31.457Z",
  "items": [
    { "id": "gold-intl-oz", "label": "Gold $/oz", "value": 3765.85, "currency": "USD", "display": "$3,765.85", "change_value": 8.96, "change_percent": 0.24, "direction": "up" },
    { "id": "usd-pkr-interbank", "label": "USD/PKR", "value": 276.75, "currency": "PKR", "display": "Rs 276.75", "change_percent": -0.01, "direction": "down" }
  ]
}
```
</details>

Manual refresh:

```bash
curl -X POST "https://live-financial-rates-hub-alchemistd.vercel.app/api/cron/sync?tier=all" \
  -H "Authorization: Bearer $CRON_SECRET"
```

---

## 4. Embeddable ticker

Copy-paste this into any website (ideally right below the masthead):

```html
<iframe
  src="https://live-financial-rates-hub-alchemistd.vercel.app/widget/ticker?theme=dark"
  width="100%" height="44"
  style="border:0;overflow:hidden;display:block"
  scrolling="no" loading="lazy"
  title="Live Market Rates Ticker"></iframe>
```

| Param | Values | Default |
|---|---|---|
| `theme` | `dark` \| `light` | `dark` |
| `speed` | seconds per scroll loop (10–300) | auto |

The widget shows Intl Gold $/oz, Gold 24K/Tola, USD/PKR (interbank & open), Petrol, BTC, ETH, KSE-100, Silver, EUR/PKR and SAR/PKR with green ▲ / red ▼ arrows, pauses on hover, refreshes every 60 s, and is served with `Content-Security-Policy: frame-ancestors *` so any domain can frame it. The `/embed` page has a live preview and a copy button.

---

## 5. Portal features

- **Top-of-page live ticker strip** (same component as the widget).
- **International vs Pakistan gold & silver board** — USD/oz & USD/g beside Sarafa 24K/22K/21K/18K per Tola and per 10 g.
- **Interactive 7-day / 30-day trend charts** (Recharts) for gold, 24K tola, silver, USD/PKR, BTC, ETH, KSE-100, petrol.
- **Gold/silver purity & weight calculator** (Tola, gram, 10 g, troy oz × 24K/22K/21K/18K, with international parity) and a **multi-currency converter** (PKR, USD, EUR, GBP, SAR, AED; interbank or open-market basis).
- **System health drawer** — per-feed primary/fallback/failed/stale status, last run & last success times, last error.
- Category pages (`/gold`, `/silver`, `/currencies`, `/petroleum`, `/crypto`, `/stocks`), search, dark mode, responsive layout.

---

## 6. Local setup

```bash
# 1. install
pnpm install

# 2. configure
cp .env.example .env.local      # fill in Supabase URL / keys and a CRON_SECRET

# 3. create the database schema
#    Supabase dashboard → SQL Editor → paste & run supabase/schema.sql

# 4. run
pnpm dev                         # http://localhost:3000

# 5. populate data (in another terminal)
pnpm sync                        # one-off full sync
pnpm cron:local                  # optional local scheduler (fast every 15 min, daily 10:00/17:00 PKT)
```

No Supabase yet? Leave the Supabase vars empty: the app falls back to an **in-memory store** and runs the pipeline on demand, so the portal and API still work locally (history then lives only in memory).

Useful scripts: `pnpm typecheck`, `pnpm build`, `pnpm sync:fast`, `pnpm sync:daily`.

---

## 7. Deployment

1. Push this repo to GitHub and import it in **Vercel**.
2. Set env vars on Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`.
3. `vercel.json` registers a daily Vercel Cron (`/api/cron/sync?tier=all`, 05:00 UTC); Vercel automatically sends the `CRON_SECRET` bearer token.
4. For the 15-minute fast tier add GitHub repo secrets `SYNC_URL` (`https://<app>/api/cron/sync`) and `CRON_SECRET`; [`.github/workflows/sync-rates.yml`](.github/workflows/sync-rates.yml) runs every 15 min (fast) and at 10:00/17:00 PKT (daily).

---

## 8. Project structure

```
app/
  api/rates/all · [category] · history/[symbol]   REST endpoints
  api/ticker · api/health/scrapers · api/cron/sync
  widget/ticker/page.tsx                          embeddable iframe ticker
  (gold|silver|currencies|petroleum|crypto|stocks|calculators|embed)/page.tsx
components/
  market-pulse.tsx                                portal UI (boards, charts, calculators, health drawer)
  portal/market-data.tsx · ticker-strip.tsx · portal-page.tsx
lib/
  etl/fetchers/{currency,metals,petroleum,crypto,stock}.ts   sources + fallbacks
  etl/{jobs,sync,validation,http,types}.ts       orchestration, sanity rules
  db/repository.ts                               Supabase + in-memory repository
  data.ts                                        read-side service (grouping, ticker, health)
  config.ts                                      constants, static fallbacks
supabase/schema.sql                              database schema
scripts/sync.mjs                                 CLI trigger / local scheduler
.github/workflows/sync-rates.yml                 15-min scheduled sync
vercel.json                                      Vercel Cron
```

## Notes & limitations

- Pakistani local sources (Sarafa, open market, fuel) are scraped from public pages; some sites block datacenter traffic, which is exactly what the fallback chain and health endpoint handle (e.g. silver falls back to the parity formula, fuel to the static notified-price config — update `PETROLEUM_STATIC` on each government revision).
- Rates are indicative and for information only — not financial advice.
