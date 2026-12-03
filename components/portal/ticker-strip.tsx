"use client"

import { useTicker } from "@/components/portal/market-data"
import { fmt } from "@/lib/format"
import type { TickerItem } from "@/types/market"

const ARROW = { up: "▲", down: "▼", flat: "■" } as const

function Item({ item }: { item: TickerItem }) {
  return (
    <div className="ticker-item">
      <span className="ticker-name">{item.label}</span>
      <b>{item.display}</b>
      <span className={`change ${item.direction}`}>
        {ARROW[item.direction]} {item.change_percent > 0 ? "+" : ""}
        {fmt(item.change_percent, 2)}%
      </span>
    </div>
  )
}

/**
 * Reuters/Bloomberg-style horizontally scrolling ticker.
 * Items are duplicated so the CSS marquee loops seamlessly; hover/focus pauses it.
 */
export function TickerStrip({
  initial = [],
  standalone = false,
  theme = "dark",
  speed,
  portalUrl,
}: {
  initial?: TickerItem[]
  standalone?: boolean
  theme?: "dark" | "light"
  speed?: number
  portalUrl?: string
}) {
  const items = useTicker(initial)
  const duration = speed ?? Math.max(30, items.length * 5)
  const label = (
    <>
      <span className="live-dot" />
      MARKETS
    </>
  )
  return (
    <div className={`ticker ${standalone ? `widget-${theme}` : ""}`} aria-label="Live market ticker">
      {portalUrl ? (
        <a className="ticker-label" href={portalUrl} target="_blank" rel="noopener noreferrer" title="Open full market rates">
          {label}
        </a>
      ) : (
        <div className="ticker-label">{label}</div>
      )}
      <div className="ticker-window">
        {items.length ? (
          <div className="ticker-track" tabIndex={0} aria-label="Scrolling market prices" style={{ animationDuration: `${duration}s` }}>
            {[...items, ...items].map((item, i) => (
              <Item key={`${item.id}-${i}`} item={item} />
            ))}
          </div>
        ) : (
          <div className="ticker-item">Loading live rates…</div>
        )}
      </div>
    </div>
  )
}
