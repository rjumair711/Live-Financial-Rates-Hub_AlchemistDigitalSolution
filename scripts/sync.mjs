#!/usr/bin/env node
// Trigger the ETL pipeline over HTTP.
//   node scripts/sync.mjs [fast|daily|all]           → one-off run
//   node scripts/sync.mjs --watch                     → local scheduler: fast every 15 min, daily at 10:00 & 17:00 PKT
// Reads SYNC_URL (default http://localhost:3000/api/cron/sync) and CRON_SECRET from the environment / .env.local.
import { readFileSync, existsSync } from "node:fs"

if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
}
const URL_ = process.env.SYNC_URL || "http://localhost:3000/api/cron/sync"
const SECRET = process.env.CRON_SECRET || ""

async function run(tier) {
  const started = Date.now()
  try {
    const res = await fetch(`${URL_}?tier=${tier}`, { method: "POST", headers: { Authorization: `Bearer ${SECRET}` } })
    const body = await res.json()
    console.log(`[${new Date().toISOString()}] tier=${tier} HTTP ${res.status} in ${Date.now() - started}ms`)
    for (const j of body.jobs ?? []) console.log(`  ${j.job.padEnd(22)} ${j.status.padEnd(14)} ${j.source ?? "-"} (${j.records})`)
    if (body.error) console.log("  error:", body.error)
  } catch (e) {
    console.error(`[${new Date().toISOString()}] tier=${tier} failed:`, e.message)
  }
}

const arg = process.argv[2] ?? "all"
if (arg !== "--watch") {
  await run(arg)
} else {
  console.log(`Local scheduler → ${URL_}`)
  await run("all")
  let lastDaily = ""
  setInterval(() => {
    const pkt = new Date(Date.now() + 5 * 3600_000)
    const hm = pkt.toISOString().slice(11, 16)
    const key = pkt.toISOString().slice(0, 13)
    if ((hm.startsWith("10:0") || hm.startsWith("17:0")) && lastDaily !== key) {
      lastDaily = key
      run("daily")
    }
  }, 60_000)
  setInterval(() => run("fast"), 15 * 60_000)
}
