"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import useSWR from "swr"
import useSWRInfinite from "swr/infinite"
import { Check, ChevronsUpDown, Loader2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { FONTS, FONT_WEIGHTS, type FontKey } from "@/lib/canvas/fonts"
import { fontFamilyOf } from "./font-faces"
import { ensureFontPreview, ensureGoogleFont, googleFamily, googleFontValue, isGoogleFont, previewCss } from "./font-loader"

type GoogleFont = { family: string; category: string; weights: number[]; italic: boolean; scripts: string[] }
type Page = { fonts: GoogleFont[]; total: number; hasMore: boolean }

const fetcher = async <T,>(url: string): Promise<T> => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load fonts")
  return body as T
}

const CATEGORIES = ["Sans Serif", "Serif", "Display", "Handwriting", "Monospace"] as const
const SCRIPTS = [["devanagari", "Hindi / Marathi"], ["gujarati", "Gujarati"], ["bengali", "Bengali"], ["tamil", "Tamil"], ["telugu", "Telugu"], ["kannada", "Kannada"], ["malayalam", "Malayalam"], ["gurmukhi", "Punjabi"]] as const

/** Display name of a stored font value. */
export function fontLabel(value: string) {
  return isGoogleFont(value) ? googleFamily(value) : (FONTS.find((f) => f.key === value)?.label ?? "Inter")
}

/** Weights a font really ships: built-ins from the list, Google fonts from the catalogue (fetched once, shared). */
export function useFontWeights(value: string): number[] {
  const google = isGoogleFont(value)
  const { data } = useSWR<{ font: GoogleFont }>(google ? `/api/fonts?family=${encodeURIComponent(googleFamily(value))}` : null, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 3_600_000,
  })
  if (!google) return FONT_WEIGHTS[value as FontKey] ?? [400]
  return data?.font.weights ?? [400, 700]
}

/**
 * Font picker: the built-in fonts plus the whole Google Fonts library, searchable and
 * filterable by style and Indian script. Each row is drawn in its own font using a tiny
 * preview request (just the letters of its name); the full font loads only once chosen.
 */
export function FontPicker({
  id, value, onChange, disabled,
}: { id: string; value: string; onChange: (value: string, weights: number[]) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const [debounced, setDebounced] = useState("")
  const [category, setCategory] = useState<string>("")
  const [script, setScript] = useState<string>("")
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => {
    if (isGoogleFont(value)) void ensureGoogleFont(value)
  }, [value])

  const params = (page: number) => {
    const p = new URLSearchParams({ page: String(page), limit: "40" })
    if (debounced) p.set("q", debounced)
    if (category) p.set("category", category)
    if (script) p.set("script", script)
    return `/api/fonts?${p}`
  }
  const { data, error, size, setSize, isValidating } = useSWRInfinite<Page>(
    (i, prev) => (!open || (prev && !prev.hasMore) ? null : params(i + 1)),
    fetcher,
    { revalidateOnFocus: false, revalidateFirstPage: false },
  )
  const google = useMemo(() => (data ?? []).flatMap((p) => p.fonts), [data])
  const total = data?.[0]?.total ?? 0
  const builtIns = useMemo(() => {
    const needle = debounced.toLowerCase()
    return script ? [] : FONTS.filter((f) => !needle || f.label.toLowerCase().includes(needle))
  }, [debounced, script])

  const listRef = useRef<HTMLDivElement>(null)
  const choose = (v: string, weights: number[]) => {
    onChange(v, weights)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} disabled={disabled} className="h-9 w-full justify-between px-3 font-normal" style={{ fontFamily: fontFamilyOf(value) }}>
          <span className="truncate">{fontLabel(value)}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(22rem,calc(100vw-2rem))] p-0" align="start">
        <div className="space-y-2 border-b border-border p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search 1,900+ fonts" className="h-9 pl-8" aria-label="Search fonts" autoFocus />
          </div>
          <div className="flex gap-1.5">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs" aria-label="Font style">
              <option value="">All styles</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={script} onChange={(e) => setScript(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs" aria-label="Language script">
              <option value="">Any language</option>
              {SCRIPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
        </div>
        <div
          ref={listRef}
          role="listbox"
          aria-label="Fonts"
          className="max-h-80 overflow-y-auto p-1"
          onScroll={(e) => {
            const el = e.currentTarget
            if (el.scrollTop + el.clientHeight > el.scrollHeight - 120 && !isValidating && data?.[data.length - 1]?.hasMore) void setSize(size + 1)
          }}
        >
          {builtIns.length > 0 && !category && (
            <>
              <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Built in · works offline</p>
              {builtIns.map((f) => (
                <FontRow key={f.key} label={f.label} css={fontFamilyOf(f.key)} selected={value === f.key} onSelect={() => choose(f.key, FONT_WEIGHTS[f.key])} />
              ))}
            </>
          )}
          <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Google Fonts{total ? ` · ${total.toLocaleString()}` : ""}
          </p>
          {error ? (
            <p className="px-2 py-3 text-xs text-destructive" role="alert">{(error as Error).message}</p>
          ) : !data ? (
            <p className="flex items-center gap-1.5 px-2 py-3 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Loading fonts…</p>
          ) : google.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No Google font matches “{debounced}”. Try another name or clear the filters.</p>
          ) : (
            google.map((f) => <GoogleRow key={f.family} font={f} selected={value === googleFontValue(f.family)} onSelect={() => choose(googleFontValue(f.family), f.weights)} />)
          )}
          {isValidating && data && <p className="flex items-center gap-1.5 px-2 py-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" aria-hidden="true" /> Loading more…</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function FontRow({ label, css, selected, onSelect, meta }: { label: string; css: string; selected: boolean; onSelect: () => void; meta?: string }) {
  return (
    <button type="button" role="option" aria-selected={selected} onClick={onSelect} className={`flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none ${selected ? "bg-primary/5" : ""}`}>
      <Check className={`size-3.5 shrink-0 ${selected ? "text-primary" : "invisible"}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-[15px]" style={{ fontFamily: css }}>{label}</span>
      {meta && <span className="shrink-0 text-[10px] text-muted-foreground">{meta}</span>}
    </button>
  )
}

function GoogleRow({ font, selected, onSelect }: { font: GoogleFont; selected: boolean; onSelect: () => void }) {
  useEffect(() => ensureFontPreview(font.family), [font.family])
  return <FontRow label={font.family} css={previewCss(font.family)} selected={selected} onSelect={onSelect} meta={`${font.weights.length} weight${font.weights.length === 1 ? "" : "s"}`} />
}
