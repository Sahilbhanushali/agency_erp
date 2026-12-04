"use client"

import type { ReactNode } from "react"
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react"
import { cn } from "@/lib/utils"

/** A KPI tile. With `onOpen`, the number opens the records behind it. */
export function Kpi({
  label,
  value,
  hint,
  change,
  goodWhen = "up",
  onOpen,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  /** Change vs the previous period: absolute value and optional %. */
  change?: { abs: number | null; pct: number | null; unit?: string }
  goodWhen?: "up" | "down"
  onOpen?: () => void
}) {
  const body = (
    <>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</span>
      {change && change.abs !== null ? (
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs",
            change.abs === 0
              ? "text-muted-foreground"
              : (change.abs > 0) === (goodWhen === "up")
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-700 dark:text-rose-400",
          )}
        >
          {change.abs === 0 ? <Minus className="size-3" aria-hidden="true" /> : change.abs > 0 ? <ArrowUpRight className="size-3" aria-hidden="true" /> : <ArrowDownRight className="size-3" aria-hidden="true" />}
          {change.abs > 0 ? "+" : ""}
          {change.abs}
          {change.unit ?? ""}
          {change.pct !== null && ` (${change.pct > 0 ? "+" : ""}${change.pct}%)`}
          <span className="text-muted-foreground">vs previous</span>
        </span>
      ) : change ? (
        <span className="text-xs text-muted-foreground">No comparable previous figure</span>
      ) : null}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </>
  )
  const cls = "flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-card p-4 text-left shadow-2xs"
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cn(cls, "transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")} aria-label={`${label}: view records`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}
