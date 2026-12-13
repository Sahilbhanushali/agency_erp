"use client"

import { fontFamilyOf } from "./font-faces"
import { ensureGoogleFont, isGoogleFont } from "./font-loader"
import { shapePoints } from "./canvas-element-view"
import { type CanvasElementData, contrastText, hostOf, type ImageResolver, imageSrc, num, str } from "./types"

export type ExportFormat = "png" | "jpg" | "pdf"

type Board = { id: string; title: string; kind: string; background: string; width: number | null; height: number | null }

const MAX_SIDE = 8_000

/** Loads an image as an object URL so the canvas stays exportable (no cross-origin taint). */
async function loadImage(src: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(src, { credentials: "same-origin", referrerPolicy: "no-referrer" })
    if (!res.ok) return null
    const blobUrl = URL.createObjectURL(await res.blob())
    const img = new Image()
    img.src = blobUrl
    await img.decode()
    return img
  } catch {
    return null // external host without CORS, or a broken link: drawn as a placeholder
  }
}

function applyCase(text: string, transform: string) {
  if (transform === "uppercase") return text.toUpperCase()
  if (transform === "lowercase") return text.toLowerCase()
  if (transform === "capitalize") return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  return text
}

/**
 * Renders the board with Konva, off screen, and downloads it. A DESIGN exports exactly its
 * page (e.g. 1080 × 1080); a free board exports the area its visible items cover.
 * Hidden items are left out.
 */
export async function exportBoard(board: Board, elements: CanvasElementData[], format: ExportFormat, resolveImage?: ImageResolver) {
  // The browser build: the package "main" is a Node build that needs the native `canvas` module.
  const Konva = (await import("konva/lib/index.js")).default
  const visible = elements.filter((e) => e.data.hidden !== true).sort((a, b) => a.z - b.z)

  let bounds: { x: number; y: number; width: number; height: number }
  if (board.kind === "DESIGN" && board.width && board.height) {
    bounds = { x: 0, y: 0, width: board.width, height: board.height }
  } else {
    if (visible.length === 0) throw new Error("There is nothing on the board to export yet.")
    const pad = 40
    const minX = Math.min(...visible.map((e) => e.x)) - pad
    const minY = Math.min(...visible.map((e) => e.y)) - pad
    const maxX = Math.max(...visible.map((e) => e.x + e.width)) + pad
    const maxY = Math.max(...visible.map((e) => e.y + e.height)) + pad
    bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
  }
  const pixelRatio = board.kind === "DESIGN" ? 1 : Math.max(0.25, Math.min(2, MAX_SIDE / Math.max(bounds.width, bounds.height)))

  // Fonts are declared by next/font but only downloaded on use: load the ones we need first.
  const fonts = new Set<string>()
  for (const el of visible) {
    if (el.type === "SECTION") fonts.add(`600 14px ${fontFamilyOf(str(el.data.fontFamily, "inter"))}`)
    if (["TEXT", "HEADING", "NOTE"].includes(el.type)) {
      const weight = typeof el.data.fontWeight === "number" ? el.data.fontWeight : el.type === "HEADING" || el.data.bold === true ? 700 : 400
      fonts.add(`${el.data.italic === true ? "italic " : ""}${weight} 32px ${fontFamilyOf(str(el.data.fontFamily, "inter"))}`)
    }
  }
  await Promise.all(
    visible
      .filter((el) => isGoogleFont(str(el.data.fontFamily)))
      .map((el) => ensureGoogleFont(str(el.data.fontFamily), typeof el.data.fontWeight === "number" ? el.data.fontWeight : el.type === "SECTION" ? 600 : 400, el.data.italic === true)),
  )
  await Promise.all([...fonts].map((f) => document.fonts.load(f).catch(() => null)))

  const images = new Map<string, HTMLImageElement | null>()
  await Promise.all(
    visible
      .filter((e) => e.type === "IMAGE")
      .map(async (e) => {
        const src = imageSrc(board.id, e.data, resolveImage)
        images.set(e.id, src ? await loadImage(src) : null)
      }),
  )

  const container = document.createElement("div")
  const stage = new Konva.Stage({ container, width: bounds.width, height: bounds.height })
  const layer = new Konva.Layer()
  stage.add(layer)
  layer.add(new Konva.Rect({ x: 0, y: 0, width: bounds.width, height: bounds.height, fill: board.background || "#ffffff" }))

  for (const el of visible) {
    const d = el.data
    const w = el.width
    const h = el.height
    const group = new Konva.Group({
      x: el.x - bounds.x + w / 2,
      y: el.y - bounds.y + h / 2,
      offsetX: w / 2,
      offsetY: h / 2,
      rotation: num(d.rotation, 0),
      opacity: num(d.opacity, 1),
    })
    layer.add(group)

    switch (el.type) {
      case "SECTION": {
        const color = str(d.color, "#e2e8f0")
        group.add(new Konva.Rect({ width: w, height: h, fill: `${color}55`, stroke: color, strokeWidth: 2, cornerRadius: 12 }))
        group.add(new Konva.Rect({ width: w, height: 36, fill: color, cornerRadius: [12, 12, 0, 0] }))
        group.add(new Konva.Text({ x: 12, y: 10, width: w - 24, text: str(d.title, "Section"), fontSize: 14, fontStyle: "600", fill: contrastText(color), fontFamily: fontFamilyOf(str(d.fontFamily, "inter")), ellipsis: true, wrap: "none" }))
        break
      }
      case "TEXT":
      case "HEADING": {
        const heading = el.type === "HEADING"
        const weight = typeof d.fontWeight === "number" ? d.fontWeight : heading || d.bold === true ? 700 : 400
        if (str(d.background)) group.add(new Konva.Rect({ width: w, height: h, fill: str(d.background) }))
        group.add(
          new Konva.Text({
            width: w,
            height: h,
            text: applyCase(str(d.text), str(d.textTransform)),
            fontFamily: fontFamilyOf(str(d.fontFamily, "inter")),
            fontSize: num(d.fontSize, heading ? 32 : 16),
            fontStyle: `${d.italic === true ? "italic " : ""}${weight}`,
            textDecoration: d.underline === true ? "underline" : "",
            lineHeight: num(d.lineHeight, heading ? 1.15 : 1.35),
            letterSpacing: num(d.letterSpacing, 0),
            align: str(d.align, "left"),
            fill: str(d.color, "#0f172a"),
            wrap: "word",
          }),
        )
        break
      }
      case "NOTE": {
        const color = str(d.color, "#fef08a")
        group.add(new Konva.Rect({ width: w, height: h, fill: color, cornerRadius: 6, shadowColor: "#000", shadowOpacity: 0.12, shadowBlur: 8, shadowOffsetY: 2 }))
        group.add(new Konva.Text({ x: 12, y: 12, width: w - 24, height: h - 24, text: str(d.text), fontFamily: fontFamilyOf(str(d.fontFamily, "inter")), fontSize: num(d.fontSize, 15), lineHeight: 1.35, fill: contrastText(color), wrap: "word" }))
        break
      }
      case "COLOR": {
        const hex = str(d.hex, "#6366f1")
        const label = str(d.label)
        const footer = label ? 44 : 28
        group.add(new Konva.Rect({ width: w, height: h, fill: "#ffffff", stroke: "rgba(0,0,0,0.1)", strokeWidth: 1, cornerRadius: 8 }))
        group.add(new Konva.Rect({ width: w, height: h - footer, fill: hex, cornerRadius: [8, 8, 0, 0] }))
        group.add(new Konva.Text({ x: 8, y: h - footer + 7, text: hex.toUpperCase(), fontFamily: "ui-monospace, monospace", fontSize: 12, fontStyle: "600", fill: "#1e293b" }))
        if (label) group.add(new Konva.Text({ x: 8, y: h - footer + 24, width: w - 16, text: label, fontSize: 12, fill: "#475569", fontFamily: fontFamilyOf("inter"), wrap: "none", ellipsis: true }))
        break
      }
      case "LINK": {
        const url = str(d.url)
        group.add(new Konva.Rect({ width: w, height: h, fill: "#ffffff", stroke: "#e2e8f0", strokeWidth: 1, cornerRadius: 8 }))
        group.add(new Konva.Text({ x: 12, y: 12, width: w - 24, text: hostOf(url), fontSize: 12, fill: "#64748b", fontFamily: fontFamilyOf("inter") }))
        group.add(new Konva.Text({ x: 12, y: 32, width: w - 24, height: 40, text: str(d.title) || url, fontSize: 14, fontStyle: "600", fill: "#0f172a", fontFamily: fontFamilyOf("inter"), ellipsis: true }))
        if (str(d.description)) group.add(new Konva.Text({ x: 12, y: 74, width: w - 24, height: Math.max(0, h - 86), text: str(d.description), fontSize: 12, fill: "#475569", fontFamily: fontFamilyOf("inter"), ellipsis: true }))
        break
      }
      case "SHAPE": {
        const kind = str(d.shape, "rect")
        const fill = str(d.fill) || undefined
        const stroke = str(d.stroke) || undefined
        const strokeWidth = num(d.strokeWidth, 0)
        if (kind === "rect") group.add(new Konva.Rect({ width: w, height: h, fill, stroke, strokeWidth, cornerRadius: num(d.cornerRadius, 0) }))
        else if (kind === "ellipse") group.add(new Konva.Ellipse({ x: w / 2, y: h / 2, radiusX: w / 2, radiusY: h / 2, fill, stroke, strokeWidth }))
        else if (kind === "line" || kind === "arrow") {
          const color = stroke || fill || "#0f172a"
          const width = Math.max(2, strokeWidth || 4)
          const head = Math.min(w * 0.3, h * 1.4, 48)
          group.add(
            kind === "arrow"
              ? new Konva.Arrow({ points: [0, h / 2, w, h / 2], stroke: color, fill: color, strokeWidth: width, pointerLength: head, pointerWidth: Math.min(h, head), lineCap: "round" })
              : new Konva.Line({ points: [0, h / 2, w, h / 2], stroke: color, strokeWidth: width, lineCap: "round" }),
          )
        } else {
          group.add(new Konva.Line({ points: shapePoints(kind, w, h, Math.round(num(d.points, kind === "polygon" ? 6 : 5))), closed: true, fill, stroke, strokeWidth, lineJoin: "round" }))
        }
        break
      }
      case "IMAGE": {
        const img = images.get(el.id)
        const radius = num(d.radius, 8)
        const caption = str(d.caption)
        const captionH = caption ? 28 : 0
        const frameH = h - captionH
        const clip = new Konva.Group({ clipFunc: (ctx) => { ctx.beginPath(); ctx.roundRect(0, 0, w, h, Math.min(radius, w / 2, h / 2)); ctx.closePath() } })
        group.add(clip)
        clip.add(new Konva.Rect({ width: w, height: h, fill: "#ffffff" }))
        if (img) {
          const ir = img.naturalWidth / img.naturalHeight
          const fr = w / frameH
          if (str(d.fit) === "contain") {
            const dw = ir > fr ? w : frameH * ir
            const dh = ir > fr ? w / ir : frameH
            clip.add(new Konva.Image({ image: img, x: (w - dw) / 2, y: (frameH - dh) / 2, width: dw, height: dh }))
          } else {
            const cw = ir > fr ? img.naturalHeight * fr : img.naturalWidth
            const ch = ir > fr ? img.naturalHeight : img.naturalWidth / fr
            clip.add(new Konva.Image({ image: img, width: w, height: frameH, crop: { x: (img.naturalWidth - cw) / 2, y: (img.naturalHeight - ch) / 2, width: cw, height: ch } }))
          }
        } else {
          clip.add(new Konva.Rect({ width: w, height: frameH, fill: "#f1f5f9" }))
          clip.add(new Konva.Text({ width: w, y: frameH / 2 - 7, text: "Image unavailable", align: "center", fontSize: 12, fill: "#64748b", fontFamily: fontFamilyOf("inter") }))
        }
        if (caption) clip.add(new Konva.Text({ x: 8, y: frameH + 7, width: w - 16, text: caption, fontSize: 12, fill: "#334155", fontFamily: fontFamilyOf("inter"), wrap: "none", ellipsis: true }))
        break
      }
    }
  }
  layer.draw()

  const name = (board.title.trim() || "board").replace(/[^\p{L}\p{N}\-_ ]+/gu, "").replace(/\s+/g, "-").slice(0, 80) || "board"
  try {
    if (format === "pdf") {
      const { jsPDF } = await import("jspdf")
      const dataUrl = stage.toDataURL({ mimeType: "image/jpeg", quality: 0.92, pixelRatio })
      const pdf = new jsPDF({ orientation: bounds.width >= bounds.height ? "landscape" : "portrait", unit: "px", format: [bounds.width, bounds.height], hotfixes: ["px_scaling"] })
      pdf.addImage(dataUrl, "JPEG", 0, 0, bounds.width, bounds.height)
      pdf.save(`${name}.pdf`)
    } else {
      const dataUrl = stage.toDataURL({ mimeType: format === "jpg" ? "image/jpeg" : "image/png", quality: 0.92, pixelRatio })
      const a = document.createElement("a")
      a.href = dataUrl
      a.download = `${name}.${format}`
      a.click()
    }
  } finally {
    stage.destroy()
    for (const img of images.values()) if (img?.src.startsWith("blob:")) URL.revokeObjectURL(img.src)
  }
}
