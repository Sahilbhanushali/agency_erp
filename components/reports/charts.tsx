"use client"

import { useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Small dependency-free charts for the performance reports (SVG/HTML, no chart library).
 * Follows the dataviz rules used across the app: categorical colours in fixed order from
 * --viz-1… (validated light & dark), thin marks with 4px rounded data ends, a 2px surface
 * gap between touching marks, a legend for ≥2 series, hover/focus tooltips, and text in
 * text colours — never the series colour. Every chart sits next to a table of the same
 * numbers.
 */

export const SERIES = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)"] as const

export function ChartEmpty({ children = "No data for this period and filters." }: { children?: ReactNode }) {
  return (
    <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
      {children}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; value?: string | number }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: i.color }} aria-hidden="true" />
          <span className="text-foreground">{i.label}</span>
          {i.value !== undefined && <span className="tabular-nums">{i.value}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Tooltip that follows the hovered/focused mark. */
function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; text: ReactNode } | null>(null)
  const node = tip ? (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
      style={{ left: tip.x, top: tip.y - 6 }}
    >
      {tip.text}
    </div>
  ) : null
  return { tip: node, show: setTip, hide: () => setTip(null) }
}

/** One bar per row (employees, projects…). Values on the bars; click to drill down. */
export function HBarChart({
  rows,
  format = (v) => String(v),
  max,
  onSelect,
  color = SERIES[0],
}: {
  rows: { key: string; label: string; value: number | null; note?: string }[]
  format?: (v: number) => string
  max?: number
  onSelect?: (key: string) => void
  color?: string
}) {
  const valued = rows.filter((r) => r.value !== null)
  if (!valued.length) return <ChartEmpty />
  const top = max ?? Math.max(...valued.map((r) => r.value as number), 1)
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => {
        const w = r.value === null ? 0 : Math.max(0, Math.min(100, ((r.value as number) / top) * 100))
        const content = (
          <>
            <span className="w-32 shrink-0 truncate text-left text-xs text-foreground sm:w-40" title={r.label}>
              {r.label}
            </span>
            <span className="relative h-5 flex-1">
              {r.value !== null && (
                <span className="absolute inset-y-0.5 left-0 rounded-r-[4px]" style={{ width: `${w}%`, background: color }} />
              )}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-foreground">
              {r.value === null ? <span className="text-muted-foreground">n/a</span> : format(r.value)}
            </span>
          </>
        )
        return (
          <li key={r.key}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(r.key)}
                title={r.note ?? `${r.label}: ${r.value === null ? "n/a" : format(r.value)}`}
                className="flex w-full items-center gap-2 rounded px-1 py-0.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {content}
              </button>
            ) : (
              <div className="flex items-center gap-2 px-1 py-0.5" title={r.note}>
                {content}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Stacked columns over time (e.g. completions: on time / late / no due date). */
export function StackedColumns({
  buckets,
  series,
  formatBucket,
}: {
  buckets: { bucket: string; values: number[] }[]
  series: { label: string }[]
  formatBucket: (b: string) => string
}) {
  const { tip, show, hide } = useTip()
  const totals = buckets.map((b) => b.values.reduce((a, v) => a + v, 0))
  const top = Math.max(...totals, 0)
  if (top === 0) return <ChartEmpty>Nothing was completed in this period.</ChartEmpty>
  const H = 160, gap = 2
  const ticks = [0, Math.ceil(top / 2), top]
  return (
    <div className="space-y-2">
      <div className="relative flex gap-2">
        <div className="flex h-[160px] flex-col justify-between text-right text-xs tabular-nums text-muted-foreground" aria-hidden="true">
          {[...ticks].reverse().map((t, i) => <span key={i}>{t}</span>)}
        </div>
        <div className="relative flex-1 overflow-x-auto">
          <div className="relative flex h-[160px] items-end gap-[2px] border-b border-border" style={{ minWidth: buckets.length * 10 }}>
            {[0.5, 1].map((f) => (
              <div key={f} className="pointer-events-none absolute inset-x-0 border-t border-border/60" style={{ bottom: f * H }} aria-hidden="true" />
            ))}
            {buckets.map((b, bi) => {
              const total = totals[bi]
              const label = `${formatBucket(b.bucket)}: ${total} completed${series.map((s, i) => ` · ${s.label} ${b.values[i]}`).join("")}`
              return (
                <button
                  type="button"
                  key={b.bucket}
                  aria-label={label}
                  className="group relative flex h-full max-w-6 flex-1 flex-col-reverse items-stretch focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onMouseEnter={(e) => {
                    const r = e.currentTarget.getBoundingClientRect(), p = e.currentTarget.parentElement!.getBoundingClientRect()
                    show({ x: r.left - p.left + r.width / 2, y: H - (total / top) * H, text: label })
                  }}
                  onFocus={(e) => {
                    const r = e.currentTarget.getBoundingClientRect(), p = e.currentTarget.parentElement!.getBoundingClientRect()
                    show({ x: r.left - p.left + r.width / 2, y: H - (total / top) * H, text: label })
                  }}
                  onMouseLeave={hide}
                  onBlur={hide}
                >
                  {b.values.map((v, i) => {
                    if (!v) return null
                    const isTop = b.values.slice(i + 1).every((x) => !x)
                    return (
                      <span
                        key={i}
                        className={cn("block w-full", isTop && "rounded-t-[4px]")}
                        style={{ height: Math.max(2, (v / top) * H - gap), marginTop: gap, background: SERIES[i] }}
                      />
                    )
                  })}
                </button>
              )
            })}
          </div>
          {tip}
          <div className="mt-1 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
            <span>{formatBucket(buckets[0].bucket)}</span>
            <span>{formatBucket(buckets[buckets.length - 1].bucket)}</span>
          </div>
        </div>
      </div>
      <Legend items={series.map((s, i) => ({ label: s.label, color: SERIES[i], value: buckets.reduce((a, b) => a + b.values[i], 0) }))} />
    </div>
  )
}

/** One whole split into parts (e.g. status distribution). */
export function SegmentedBar({
  parts,
  onSelect,
}: {
  parts: { key: string; label: string; value: number }[]
  onSelect?: (key: string) => void
}) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  if (total === 0) return <ChartEmpty />
  return (
    <div className="space-y-2">
      <div className="flex h-6 w-full gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.map((p, i) =>
          p.value > 0 ? (
            <button
              type="button"
              key={p.key}
              title={`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}
              aria-label={`${p.label}: ${p.value}`}
              onClick={() => onSelect?.(p.key)}
              className="h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ width: `${(p.value / total) * 100}%`, background: SERIES[i % SERIES.length] }}
            />
          ) : null,
        )}
      </div>
      <Legend items={parts.map((p, i) => ({ label: p.label, color: SERIES[i % SERIES.length], value: p.value }))} />
    </div>
  )
}
