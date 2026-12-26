"use client"

import { useRef, useState } from "react"
import toast from "react-hot-toast"
import { AlertTriangle, FileSpreadsheet, Link2, Loader2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { formatLabel } from "@/lib/content-calendar/schema"
import type { ImportResult } from "@/lib/content-calendar/import"
import { api, fmtDay } from "./api"

type Preview = Omit<ImportResult, "posts" | "rules" | "sources" | "ideas"> & {
  posts: (ImportResult["posts"][number] & { duplicate: boolean })[]
  rules: (ImportResult["rules"][number] & { duplicate: boolean })[]
  sources: (ImportResult["sources"][number] & { duplicate: boolean })[]
  ideas: (ImportResult["ideas"][number] & { duplicate: boolean })[]
}
type Counts = { posts: number; rules: number; sources: number; ideas: number }

/**
 * Import a planning workbook: pick the .xlsx, see exactly what it holds and what would be
 * created (duplicates already in the project are marked and skipped), then confirm.
 */
export function ImportDialog({ projectId, open, onClose, onImported }: { projectId: string; open: boolean; onClose: () => void; onImported: (firstDate: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  // Where the workbook comes from: a picked file, or a shared Google Sheets / Drive link.
  const [source, setSource] = useState<{ file: File } | { link: string } | null>(null)
  const [link, setLink] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<"read" | "import" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/projects/${projectId}/content/calendar/import`

  const reset = () => {
    setSource(null)
    setLink("")
    setPreview(null)
    setError(null)
    if (input.current) input.current.value = ""
  }
  const close = () => {
    if (busy) return
    reset()
    onClose()
  }

  const formFor = (src: { file: File } | { link: string }) => {
    const form = new FormData()
    if ("file" in src) form.append("file", src.file)
    else form.append("url", src.link)
    return form
  }

  const read = async (src: { file: File } | { link: string }) => {
    setSource(src)
    setPreview(null)
    setError(null)
    setBusy("read")
    try {
      setPreview(await api<Preview>(`${url}?dryRun=1`, { form: formFor(src) }))
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that sheet")
    } finally {
      setBusy(null)
    }
  }

  const commit = async () => {
    if (!source || !preview) return
    setBusy("import")
    try {
      const res = await api<{ created: Counts; skipped: Counts }>(url, { form: formFor(source) })
      const c = res.created
      toast.success(`Imported ${c.posts} posts, ${c.rules} rules, ${c.sources} sources and ${c.ideas} ideas`)
      const first = preview.posts.filter((p) => p.date && !p.duplicate).map((p) => p.date!).sort()[0] ?? null
      reset()
      onImported(first)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import")
    } finally {
      setBusy(null)
    }
  }

  const fresh = preview && {
    posts: preview.posts.filter((p) => !p.duplicate).length,
    rules: preview.rules.filter((r) => !r.duplicate).length,
    sources: preview.sources.filter((s) => !s.duplicate).length,
    ideas: preview.ideas.filter((i) => !i.duplicate).length,
  }
  const nothing = fresh && fresh.posts + fresh.rules + fresh.sources + fresh.ideas === 0

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import a planning sheet</DialogTitle>
          <DialogDescription>
            Paste the Google Sheet&apos;s link, or upload it as .xlsx. Each dated row becomes a draft post;
            the Rules, Trends &amp; sources, and Parked / Reel ideas tabs come in too. Nothing is created until you confirm.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="Planning workbook"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void read({ file: f })
          }}
        />
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (link.trim()) void read({ link: link.trim() })
          }}
        >
          <label htmlFor="sheet-link" className="text-sm font-medium">Google Sheets link</label>
          <div className="flex gap-2">
            <input
              id="sheet-link"
              type="url"
              inputMode="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              aria-describedby="sheet-link-hint"
              disabled={!!busy}
              className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
            <Button type="submit" variant="secondary" className="h-10" disabled={!!busy || !link.trim()}>
              {busy === "read" && source && "link" in source ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />} Read sheet
            </Button>
          </div>
          <p id="sheet-link-hint" className="text-xs text-muted-foreground">
            The sheet must be shared as &ldquo;Anyone with the link can view&rdquo;. Every tab is read.
          </p>
        </form>
        <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
          <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
        </div>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={!!busy}
          className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-border p-4 text-left hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {busy === "read" && source && "file" in source ? <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden="true" /> : <FileSpreadsheet className="size-6 text-muted-foreground" aria-hidden="true" />}
          <span>
            <span className="block text-sm font-medium">{source && "file" in source ? source.file.name : "Upload a .xlsx file"}</span>
            <span className="block text-xs text-muted-foreground">{busy === "read" && source && "file" in source ? "Reading…" : source && "file" in source ? "Choose another" : "Up to 5 MB"}</span>
          </span>
        </button>

        {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        {preview && fresh && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["posts", "rules", "sources", "ideas"] as const).map((k) => (
                <div key={k} className="rounded-lg border border-border p-2.5">
                  <dt className="text-xs capitalize text-muted-foreground">{k}</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {fresh[k]}
                    {preview[k].length > fresh[k] && <span className="ml-1 text-xs font-normal text-muted-foreground">+{preview[k].length - fresh[k]} already here</span>}
                  </dd>
                </div>
              ))}
            </dl>

            {preview.warnings.length > 0 && (
              <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                {preview.warnings.map((w) => <li key={w} className="flex gap-1.5"><AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />{w}</li>)}
              </ul>
            )}

            {preview.posts.length > 0 && (
              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <caption className="sr-only">Posts in the file</caption>
                  <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
                    <tr><th className="px-2 py-1.5 font-medium">Date</th><th className="px-2 py-1.5 font-medium">Format</th><th className="px-2 py-1.5 font-medium">Title</th><th className="px-2 py-1.5 font-medium">Notes</th></tr>
                  </thead>
                  <tbody>
                    {preview.posts.map((p) => (
                      <tr key={p.row} className={cn("border-t border-border align-top", p.duplicate && "text-muted-foreground line-through")}>
                        <td className="whitespace-nowrap px-2 py-1.5">{p.date ? fmtDay(p.date, { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                        <td className="px-2 py-1.5">{formatLabel(p.type)}</td>
                        <td className="px-2 py-1.5">{p.title}</td>
                        <td className="px-2 py-1.5 text-muted-foreground">
                          {[p.duplicate ? "Already in this project — skipped" : null, ...p.warnings, p.brackets.length ? `To verify: ${p.brackets.join(", ")}` : null].filter(Boolean).join(" · ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Sheets read: {preview.sheets.map((s) => `${s.name} (${s.used})`).join(", ") || "none"}</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={!!busy}>Cancel</Button>
          <Button onClick={commit} disabled={!preview || !!busy || !!nothing}>
            {busy === "import" ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-1.5 size-4" aria-hidden="true" />}
            {nothing ? "Nothing new to import" : fresh ? `Import ${fresh.posts} posts` : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
