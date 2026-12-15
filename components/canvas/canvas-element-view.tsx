"use client"

import type { CSSProperties } from "react"
import { ExternalLink, ImageOff, MessageSquare } from "lucide-react"
import { useEffect, useState } from "react"
import { fontFamilyOf } from "./font-faces"
import { ensureGoogleFont, isGoogleFont } from "./font-loader"
import { type CanvasElementData, contrastText, hostOf, type ImageResolver, imageSrc, num, str } from "./types"

/** CSS for an element's text styling (fonts, weight, spacing…), shared by every text type. */
export function textStyle(d: Record<string, unknown>, defaults: { fontSize: number; fontWeight: number; lineHeight: number }): CSSProperties {
  const weight = typeof d.fontWeight === "number" ? d.fontWeight : d.bold === true ? 700 : defaults.fontWeight
  const align = str(d.align, "left")
  return {
    fontFamily: fontFamilyOf(str(d.fontFamily, "inter")),
    fontSize: num(d.fontSize, defaults.fontSize),
    fontWeight: weight,
    fontStyle: d.italic === true ? "italic" : "normal",
    textDecoration: d.underline === true ? "underline" : "none",
    lineHeight: num(d.lineHeight, defaults.lineHeight),
    letterSpacing: `${num(d.letterSpacing, 0)}px`,
    textAlign: (["left", "center", "right", "justify"].includes(align) ? align : "left") as CSSProperties["textAlign"],
    textTransform: (["uppercase", "lowercase", "capitalize"].includes(str(d.textTransform)) ? str(d.textTransform) : "none") as CSSProperties["textTransform"],
    color: str(d.color, "#0f172a"),
    backgroundColor: str(d.background) || undefined,
  }
}

/** What one element looks like on the board. Purely visual: interaction lives in the editor. */
export function CanvasElementView({ canvasId, element, resolveImage }: { canvasId: string; element: CanvasElementData; resolveImage?: ImageResolver }) {
  const d = element.data
  // Google fonts load on first use, once per style for the whole page (font-loader.ts).
  const font = str(d.fontFamily)
  const weight = typeof d.fontWeight === "number" ? d.fontWeight : element.type === "SECTION" ? 600 : element.type === "HEADING" || d.bold === true ? 700 : 400
  const italic = d.italic === true
  useEffect(() => {
    if (isGoogleFont(font)) void ensureGoogleFont(font, weight, italic)
  }, [font, weight, italic])
  switch (element.type) {
    case "SECTION": {
      const color = str(d.color, "#e2e8f0")
      return (
        <div className="flex h-full w-full flex-col rounded-xl border-2" style={{ borderColor: color, backgroundColor: `${color}55` }}>
          <div className="rounded-t-lg px-3 py-2 text-sm font-semibold" style={{ backgroundColor: color, color: contrastText(color), fontFamily: fontFamilyOf(str(d.fontFamily, "inter")) }}>
            {str(d.title, "Section")}
          </div>
        </div>
      )
    }
    case "HEADING":
      return (
        <div className="h-full w-full overflow-hidden whitespace-pre-wrap break-words" style={textStyle(d, { fontSize: 32, fontWeight: 700, lineHeight: 1.15 })}>
          {str(d.text) || <span className="opacity-40">Heading</span>}
        </div>
      )
    case "TEXT":
      return (
        <div className="h-full w-full overflow-hidden whitespace-pre-wrap break-words" style={textStyle(d, { fontSize: 16, fontWeight: 400, lineHeight: 1.35 })}>
          {str(d.text) || <span className="opacity-40">Double-click or use the panel to write…</span>}
        </div>
      )
    case "NOTE": {
      const color = str(d.color, "#fef08a")
      return (
        <div
          className="h-full w-full overflow-hidden whitespace-pre-wrap break-words rounded-md p-3 leading-snug shadow-md"
          style={{ backgroundColor: color, color: contrastText(color), fontFamily: fontFamilyOf(str(d.fontFamily, "inter")), fontSize: num(d.fontSize, 15) }}
        >
          {str(d.text) || <span className="opacity-50">Empty note</span>}
        </div>
      )
    }
    case "COLOR": {
      const hex = str(d.hex, "#6366f1")
      return (
        <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-black/10 bg-white shadow-sm">
          <div className="flex-1" style={{ backgroundColor: hex }} />
          <div className="px-2 py-1.5 text-xs text-slate-800">
            <p className="font-mono font-semibold uppercase">{hex}</p>
            {str(d.label) && <p className="line-clamp-1 text-slate-600">{str(d.label)}</p>}
          </div>
        </div>
      )
    }
    case "LINK": {
      const url = str(d.url)
      return (
        <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-white p-3 text-slate-900 shadow-sm">
          <p className="flex items-center gap-1 text-xs text-slate-500">
            <ExternalLink className="size-3" aria-hidden="true" />
            {hostOf(url)}
          </p>
          <p className="mt-1 line-clamp-2 text-sm font-semibold">{str(d.title) || url}</p>
          {str(d.description) && <p className="mt-1 line-clamp-3 text-xs text-slate-600">{str(d.description)}</p>}
        </div>
      )
    }
    case "SHAPE":
      return <ShapeView width={element.width} height={element.height} data={d} />
    case "IMAGE":
      return <ImageElement canvasId={canvasId} data={d} resolve={resolveImage} />
  }
}

/** Points for a star or regular polygon inside a w × h box. */
export function shapePoints(kind: string, w: number, h: number, n: number): number[] {
  const cx = w / 2, cy = h / 2
  if (kind === "triangle") return [w / 2, 0, w, h, 0, h]
  const pts: number[] = []
  const count = kind === "star" ? n * 2 : n
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count
    const r = kind === "star" && i % 2 === 1 ? 0.45 : 1
    pts.push(cx + Math.cos(a) * (w / 2) * r, cy + Math.sin(a) * (h / 2) * r)
  }
  return pts
}

function ShapeView({ width, height, data }: { width: number; height: number; data: Record<string, unknown> }) {
  const kind = str(data.shape, "rect")
  const fill = str(data.fill) || "none"
  const stroke = str(data.stroke) || "none"
  const sw = num(data.strokeWidth, 0)
  const pad = sw / 2
  const w = Math.max(1, width), h = Math.max(1, height)
  const common = { fill, stroke, strokeWidth: sw, vectorEffect: "non-scaling-stroke" as const }
  const lineColor = str(data.stroke) || str(data.fill) || "#0f172a"
  const lineWidth = Math.max(2, sw || 4)
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" className="block overflow-visible">
      {kind === "rect" && <rect x={pad} y={pad} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} rx={num(data.cornerRadius, 0)} {...common} />}
      {kind === "ellipse" && <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - pad)} ry={Math.max(0, h / 2 - pad)} {...common} />}
      {(kind === "triangle" || kind === "star" || kind === "polygon") && (
        <polygon points={shapePoints(kind, w, h, Math.round(num(data.points, kind === "polygon" ? 6 : 5))).join(" ")} {...common} strokeLinejoin="round" />
      )}
      {kind === "line" && <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke={lineColor} strokeWidth={lineWidth} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      {kind === "arrow" && (
        <>
          <line x1={0} y1={h / 2} x2={w - Math.min(w * 0.25, h * 1.2, 40)} y2={h / 2} stroke={lineColor} strokeWidth={lineWidth} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <polygon points={`${w},${h / 2} ${w - Math.min(w * 0.3, h * 1.4, 48)},0 ${w - Math.min(w * 0.3, h * 1.4, 48)},${h}`} fill={lineColor} />
        </>
      )}
    </svg>
  )
}

function ImageElement({ canvasId, data, resolve }: { canvasId: string; data: Record<string, unknown>; resolve?: ImageResolver }) {
  const [failed, setFailed] = useState(false)
  const src = imageSrc(canvasId, data, resolve)
  const caption = str(data.caption)
  return (
    <figure className="flex h-full w-full flex-col overflow-hidden bg-white shadow-sm" style={{ borderRadius: num(data.radius, 8) }}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked image or a user-supplied link
        <img
          src={src}
          alt={str(data.alt)}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`min-h-0 w-full flex-1 ${str(data.fit) === "contain" ? "object-contain" : "object-cover"}`}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 bg-slate-100 text-xs text-slate-500">
          <ImageOff className="size-5" aria-hidden="true" />
          Image unavailable
        </div>
      )}
      {caption && <figcaption className="line-clamp-2 px-2 py-1 text-xs text-slate-700">{caption}</figcaption>}
    </figure>
  )
}

export function CommentCountBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <span
      className="absolute -right-2 -top-2 z-10 flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground shadow"
      aria-label={`${count} comment${count === 1 ? "" : "s"}`}
    >
      <MessageSquare className="size-2.5" aria-hidden="true" />
      {count}
    </span>
  )
}
