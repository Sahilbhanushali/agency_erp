"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { badgeVariant } from "@/lib/ui/status-tone"
import { formatFollowers, STATUS_LABEL, STATUS_TONE } from "./labels"

type Summary = {
  dryRun: boolean
  rows: number
  create: number
  update: number
  unchanged: number
  mergedInFile: number
  skipped: { line: number; error: string }[]
  unmappedColumns: string[]
  sample: { name: string; handle: string | null; followers: number | null; location: string | null; niches: string | null; status: string | null }[]
}

const MAX_BYTES = 2 * 1024 * 1024

/**
 * Import from a Google Sheet link or a CSV file. Always previews first: nothing is written
 * until the person has seen what will be added, filled in and skipped.
 */
export function ImportInfluencersDialog({ open, onOpenChange, onImported }: { open: boolean; onOpenChange: (o: boolean) => void; onImported: () => void }) {
  const [source, setSource] = useState<"sheet" | "csv">("sheet")
  const [url, setUrl] = useState("")
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null)
  const [busy, setBusy] = useState<"preview" | "import" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<Summary | null>(null)

  const reset = () => {
    setPreview(null)
    setError(null)
  }
  const close = (o: boolean) => {
    if (busy) return
    onOpenChange(o)
    if (!o) {
      reset()
      setUrl("")
      setCsv(null)
    }
  }

  const run = async (dryRun: boolean) => {
    setBusy(dryRun ? "preview" : "import")
    setError(null)
    try {
      const res = await fetch("/api/influencers/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(source === "sheet" ? { source, url, dryRun } : { source, csv: csv?.text ?? "", dryRun }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "The import failed")
      if (dryRun) setPreview(body)
      else {
        toast.success(`Imported: ${body.create} added, ${body.update} updated`)
        onImported()
        close(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The import failed")
    } finally {
      setBusy(null)
    }
  }

  const ready = source === "sheet" ? url.trim().length > 0 : !!csv
  const nothingToDo = preview && preview.create + preview.update === 0

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import influencers</DialogTitle>
          <DialogDescription>
            Columns are recognised by their titles (name, followers, Instagram link, phone, email, location, niche, real-estate fit, budget/status).
            People already here are matched by Instagram username, then phone — only their empty fields are filled, nothing is overwritten.
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <Tabs value={source} onValueChange={(v) => { setSource(v as "sheet" | "csv"); setError(null) }} className="py-2">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="sheet">Google Sheet link</TabsTrigger>
              <TabsTrigger value="csv">CSV file</TabsTrigger>
            </TabsList>
            <TabsContent value="sheet" className="space-y-1.5 pt-3">
              <Label htmlFor="import-url">Sheet link</Label>
              <Input id="import-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" aria-describedby="import-url-hint" />
              <p id="import-url-hint" className="text-xs text-muted-foreground">The sheet must be shared as “Anyone with the link can view”. The tab in the link (gid) is the one imported.</p>
            </TabsContent>
            <TabsContent value="csv" className="space-y-1.5 pt-3">
              <Label htmlFor="import-file">CSV file</Label>
              <Input
                id="import-file"
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  setError(null)
                  if (!file) return setCsv(null)
                  if (file.size > MAX_BYTES) {
                    setCsv(null)
                    return setError("That file is larger than 2 MB.")
                  }
                  setCsv({ name: file.name, text: await file.text() })
                }}
                className="h-11 file:mr-3"
              />
              <p className="text-xs text-muted-foreground">In Google Sheets or Excel: File → Download → Comma-separated values (.csv).</p>
            </TabsContent>
          </Tabs>
        ) : (
          <div className="space-y-4 py-2" aria-live="polite">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Will be added", preview.create, "text-emerald-700 dark:text-emerald-400"],
                ["Empty fields filled", preview.update, "text-blue-700 dark:text-blue-400"],
                ["Already up to date", preview.unchanged, "text-muted-foreground"],
                ["Rows skipped", preview.skipped.length, preview.skipped.length ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"],
              ].map(([label, n, cls]) => (
                <div key={label as string} className="rounded-lg border border-border p-3">
                  <p className={`text-2xl font-bold tabular-nums ${cls}`}>{n as number}</p>
                  <p className="text-xs text-muted-foreground">{label as string}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {preview.rows} rows read.{preview.mergedInFile ? ` ${preview.mergedInFile} repeated profile${preview.mergedInFile === 1 ? " was" : "s were"} merged into one.` : ""}
              {preview.unmappedColumns.length ? ` Unrecognised columns (${preview.unmappedColumns.join(", ")}) are kept in each person's notes.` : ""}
              {" "}Rates, remarks and the original “Budget” text are kept in the notes too.
            </p>

            {preview.sample.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <caption className="sr-only">First people that will be added</caption>
                  <thead className="bg-muted/40 text-left text-muted-foreground">
                    <tr><th scope="col" className="px-3 py-2 font-medium">Name</th><th scope="col" className="px-3 py-2 text-right font-medium">Followers</th><th scope="col" className="px-3 py-2 font-medium">Location</th><th scope="col" className="px-3 py-2 font-medium">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.sample.map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2"><span className="font-medium">{r.name}</span>{r.handle && <span className="block text-muted-foreground">@{r.handle}</span>}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatFollowers(r.followers)}</td>
                        <td className="px-3 py-2">{r.location ?? "—"}</td>
                        <td className="px-3 py-2">{r.status ? <Badge variant={badgeVariant(STATUS_TONE[r.status])}>{STATUS_LABEL[r.status]}</Badge> : <span className="text-muted-foreground">Not approached</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.skipped.length > 0 && (
              <details className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-3.5" aria-hidden="true" /> {preview.skipped.length} row{preview.skipped.length === 1 ? "" : "s"} will be skipped
                </summary>
                <ul className="mt-2 space-y-0.5 text-muted-foreground">
                  {preview.skipped.slice(0, 50).map((s) => <li key={s.line}>Row {s.line}: {s.error}</li>)}
                </ul>
              </details>
            )}
            {nothingToDo && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" aria-hidden="true" /> Everyone in this sheet is already in the directory.</p>
            )}
          </div>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <DialogFooter className="gap-2">
          {preview ? (
            <>
              <Button variant="outline" onClick={reset} disabled={!!busy}>Back</Button>
              <Button onClick={() => run(false)} disabled={!!busy || !!nothingToDo} className="gap-1.5">
                {busy === "import" && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                Import {preview.create + preview.update} {preview.create + preview.update === 1 ? "person" : "people"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)} disabled={!!busy}>Cancel</Button>
              <Button onClick={() => run(true)} disabled={!ready || !!busy} className="gap-1.5">
                {busy === "preview" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="size-4" aria-hidden="true" />}
                Preview import
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
