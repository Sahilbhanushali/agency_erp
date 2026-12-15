"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Download, Loader2, Maximize, Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { CanvasElementView } from "./canvas-element-view"
import { exportBoard, type ExportFormat } from "./export-board"
import { FONT_CLASSNAMES } from "./font-faces"
import type { CanvasElementData, ElementType } from "./types"

type PublicBoard = {
  id: string
  title: string
  description: string | null
  kind: string
  background: string
  width: number | null
  height: number | null
  updatedAt: string
  client: { name: string } | null
  elements: { id: string; type: string; x: number; y: number; width: number; height: number; z: number; data: unknown }[]
}

const MIN_SCALE = 0.1
const MAX_SCALE = 3

/** Read-only board for a public share link: pan, zoom and download. No editing, no people. */
export function PublicBoardViewer({ token, board }: { token: string; board: PublicBoard }) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const [exporting, setExporting] = useState<ExportFormat | null>(null)

  const elements: CanvasElementData[] = useMemo(
    () =>
      board.elements.map((e) => ({
        ...e,
        type: e.type as ElementType,
        data: (e.data ?? {}) as Record<string, unknown>,
        createdBy: null,
        _count: { comments: 0 },
      })),
    [board.elements],
  )
  const resolveImage = useCallback((key: string) => `/api/share/board/${encodeURIComponent(token)}/images?key=${encodeURIComponent(key)}`, [token])
  const isDesign = board.kind === "DESIGN" && !!board.width && !!board.height

  const fit = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const box = isDesign
      ? { minX: 0, minY: 0, maxX: board.width!, maxY: board.height! }
      : elements.length
        ? {
            minX: Math.min(...elements.map((e) => e.x)),
            minY: Math.min(...elements.map((e) => e.y)),
            maxX: Math.max(...elements.map((e) => e.x + e.width)),
            maxY: Math.max(...elements.map((e) => e.y + e.height)),
          }
        : { minX: 0, minY: 0, maxX: 800, maxY: 600 }
    const pad = 32
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((el.clientWidth - pad * 2) / (box.maxX - box.minX || 1), (el.clientHeight - pad * 2) / (box.maxY - box.minY || 1), 1)))
    setView({
      scale,
      x: (el.clientWidth - (box.maxX - box.minX) * scale) / 2 - box.minX * scale,
      y: (el.clientHeight - (box.maxY - box.minY) * scale) / 2 - box.minY * scale,
    })
  }, [board.height, board.width, elements, isDesign])

  useEffect(() => {
    fit()
    window.addEventListener("resize", fit)
    return () => window.removeEventListener("resize", fit)
  }, [fit])

  const zoom = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const el = viewportRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = (clientX ?? rect.left + rect.width / 2) - rect.left
    const cy = (clientY ?? rect.top + rect.height / 2) - rect.top
    setView((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor))
      const k = scale / v.scale
      return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    })
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [zoom])

  const download = async (format: ExportFormat) => {
    setExporting(format)
    try {
      await exportBoard(board, elements, format, resolveImage)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed")
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className={`${FONT_CLASSNAMES} flex h-dvh flex-col bg-slate-100`}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{board.title}</h1>
          <p className="text-xs text-slate-500">
            {board.client ? `${board.client.name} · ` : ""}
            {board.kind === "MOODBOARD" ? "Mood board" : isDesign ? `Design · ${board.width}×${board.height}` : "Board"} · View only · Updated{" "}
            {new Date(board.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" className="size-11" onClick={() => zoom(1 / 1.2)} aria-label="Zoom out"><Minus className="size-4" aria-hidden="true" /></Button>
          <span className="w-12 text-center text-xs tabular-nums text-slate-600" aria-live="polite">{Math.round(view.scale * 100)}%</span>
          <Button type="button" variant="ghost" size="icon" className="size-11" onClick={() => zoom(1.2)} aria-label="Zoom in"><Plus className="size-4" aria-hidden="true" /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-11" onClick={fit} aria-label="Fit to screen"><Maximize className="size-4" aria-hidden="true" /></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="min-h-11 gap-1.5" disabled={!!exporting}>
                {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                Download
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void download("png")}>PNG image</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void download("jpg")}>JPG image</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void download("pdf")}>PDF document</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {board.description && <p className="border-b border-slate-200 bg-white px-4 pb-3 text-sm text-slate-600">{board.description}</p>}

      <div
        ref={viewportRef}
        className="relative flex-1 cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
        style={{
          backgroundColor: isDesign ? "#e2e8f0" : board.background,
          backgroundImage: "radial-gradient(circle, rgba(100,116,139,0.22) 1px, transparent 1px)",
          backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        role="img"
        aria-label={`${board.title}: ${elements.length} item${elements.length === 1 ? "" : "s"}. Drag to pan; use the zoom buttons or Ctrl and scroll to zoom.`}
      >
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          {isDesign && <div className="absolute left-0 top-0 shadow-[0_2px_24px_rgba(15,23,42,0.18)]" style={{ width: board.width!, height: board.height!, backgroundColor: board.background }} />}
          {elements.map((el) => (
            <div
              key={el.id}
              className="absolute"
              style={{
                left: el.x, top: el.y, width: el.width, height: el.height, zIndex: el.z + 100_001,
                transform: Number(el.data.rotation) ? `rotate(${Number(el.data.rotation)}deg)` : undefined,
                opacity: Number(el.data.opacity ?? 1),
              }}
            >
              <CanvasElementView canvasId={board.id} element={el} resolveImage={resolveImage} />
            </div>
          ))}
        </div>
        {elements.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-lg bg-white/90 px-4 py-3 text-sm text-slate-600 shadow-sm">Nothing has been added to this board yet.</p>
          </div>
        )}
      </div>
    </div>
  )
}
