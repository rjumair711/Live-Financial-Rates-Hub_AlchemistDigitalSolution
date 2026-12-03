-- =====================================================================
-- Live Financial Rates Hub — Supabase (PostgreSQL) schema
-- Run once in the Supabase SQL editor (or `psql -f supabase/schema.sql`).
-- Idempotent: safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- latest_rates: one row per tracked instrument, upserted on every sync
-- ---------------------------------------------------------------------
create table if not exists public.latest_rates (
  id              text primary key,                -- stable slug, e.g. 'gold-24k-tola'
  category        text not null check (category in ('gold','silver','currency','petroleum','crypto','stock')),
  market_scope    text not null check (market_scope in ('international','pakistan_interbank','pakistan_open','sarafa','pakistan')),
  symbol          text not null,                   -- e.g. 'XAU/USD', 'USD/PKR', '24K', 'BTC', 'KSE100'
  name            text not null,
  purity_karat    smallint check (purity_karat in (18,21,22,24)),
  unit            text not null,                   -- 'oz' | 'gram' | 'tola' | '10g' | 'litre' | 'coin' | 'points' | 'currency'
  buy_price       numeric(20,6),
  sell_price      numeric(20,6),
  price_usd       numeric(20,6),
  price_pkr       numeric(20,6),
  change_value    numeric(20,6) not null default 0,
  change_percent  numeric(10,4) not null default 0,
  source_name     text not null,
  is_fallback     boolean not null default false,  -- true when a secondary/derived source produced the value
  sort_order      integer not null default 0,
  updated_at      timestamptz not null default now()
);

create index if not exists latest_rates_category_idx on public.latest_rates (category, sort_order);

-- ---------------------------------------------------------------------
-- rate_history: time-series log (one point per rate per sync run)
-- ---------------------------------------------------------------------
create table if not exists public.rate_history (
  id           bigint generated always as identity primary key,
  rate_id      text not null references public.latest_rates(id) on delete cascade,
  price_usd    numeric(20,6),
  price_pkr    numeric(20,6),
  recorded_at  timestamptz not null default now()
);

create index if not exists rate_history_rate_time_idx on public.rate_history (rate_id, recorded_at desc);

-- ---------------------------------------------------------------------
-- scraper_logs: one row per category job per sync run
-- ---------------------------------------------------------------------
create table if not exists public.scraper_logs (
  id               bigint generated always as identity primary key,
  job_name         text not null,                  -- 'gold' | 'silver' | 'currency' | 'petroleum' | 'crypto' | 'stock'
  status           text not null check (status in ('success','fallback_used','failed')),
  records_updated  integer not null default 0,
  source_used      text,
  error_message    text,
  execution_ms     integer not null default 0,
  ran_at           timestamptz not null default now()
);

create index if not exists scraper_logs_job_time_idx on public.scraper_logs (job_name, ran_at desc);

-- ---------------------------------------------------------------------
-- Row Level Security
-- Public (anon) may READ everything; only the service role (server-side
-- sync worker) may write. The service role bypasses RLS automatically.
-- ---------------------------------------------------------------------
alter table public.latest_rates enable row level security;
alter table public.rate_history enable row level security;
alter table public.scraper_logs enable row level security;

drop policy if exists "public read latest_rates" on public.latest_rates;
create policy "public read latest_rates" on public.latest_rates for select using (true);

drop policy if exists "public read rate_history" on public.rate_history;
create policy "public read rate_history" on public.rate_history for select using (true);

drop policy if exists "public read scraper_logs" on public.scraper_logs;
create policy "public read scraper_logs" on public.scraper_logs for select using (true);

-- ---------------------------------------------------------------------
-- RPC: reference point for 24h change.
-- Per rate: the newest point that is >= 24h old; if none exists yet,
-- the oldest point available (so change = "since tracking began").
-- ---------------------------------------------------------------------
create or replace function public.rate_reference_24h()
returns table (rate_id text, price_usd numeric, price_pkr numeric, recorded_at timestamptz)
language sql stable set search_path = public as $$
  select distinct on (h.rate_id) h.rate_id, h.price_usd, h.price_pkr, h.recorded_at
  from public.rate_history h
  where h.recorded_at >= now() - interval '7 days'
  order by h.rate_id,
           (h.recorded_at <= now() - interval '24 hours') desc,
           case when h.recorded_at <= now() - interval '24 hours' then h.recorded_at end desc nulls last,
           h.recorded_at asc;
$$;

-- ---------------------------------------------------------------------
-- RPC: bucketed history for 7-day / 30-day charts (keeps payloads small)
-- ---------------------------------------------------------------------
create or replace function public.rate_history_bucketed(p_rate_id text, p_days integer default 7, p_bucket_minutes integer default 60)
returns table (bucket timestamptz, price_usd numeric, price_pkr numeric)
language sql stable set search_path = public as $$
  select to_timestamp(floor(extract(epoch from h.recorded_at) / (p_bucket_minutes * 60)) * (p_bucket_minutes * 60)) as bucket,
         round(avg(h.price_usd), 6) as price_usd,
         round(avg(h.price_pkr), 6) as price_pkr
  from public.rate_history h
  where h.rate_id = p_rate_id
    and h.recorded_at >= now() - make_interval(days => least(greatest(p_days, 1), 365))
  group by 1
  order by 1;
$$;

-- ---------------------------------------------------------------------
-- RPC: pipeline health — last run / last success / 24h counters per job
-- ---------------------------------------------------------------------
create or replace function public.scraper_health()
returns table (job_name text, last_run_at timestamptz, last_status text, last_source text, last_error text,
               last_records integer, last_execution_ms integer, last_success_at timestamptz,
               runs_24h bigint, failures_24h bigint)
language sql stable set search_path = public as $$
  with latest as (
    select distinct on (l.job_name) l.* from public.scraper_logs l order by l.job_name, l.ran_at desc
  ), ok as (
    select l.job_name, max(l.ran_at) as last_success_at from public.scraper_logs l where l.status <> 'failed' group by l.job_name
  ), agg as (
    select l.job_name, count(*) as runs_24h, count(*) filter (where l.status = 'failed') as failures_24h
    from public.scraper_logs l where l.ran_at > now() - interval '24 hours' group by l.job_name
  )
  select latest.job_name, latest.ran_at, latest.status, latest.source_used, latest.error_message,
         latest.records_updated, latest.execution_ms, ok.last_success_at,
         coalesce(agg.runs_24h, 0), coalesce(agg.failures_24h, 0)
  from latest left join ok using (job_name) left join agg using (job_name);
$$;

-- ---------------------------------------------------------------------
-- Housekeeping: keep history bounded (~120 days) — called by the sync worker
-- ---------------------------------------------------------------------
create or replace function public.prune_old_history(keep_days integer default 120)
returns void language sql security definer set search_path = public as $$
  delete from public.rate_history where recorded_at < now() - make_interval(days => keep_days);
  delete from public.scraper_logs where ran_at < now() - make_interval(days => 30);
$$;

revoke all on function public.prune_old_history(integer) from public, anon, authenticated;
grant execute on function public.prune_old_history(integer) to service_role;
