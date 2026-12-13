/**
 * The fonts boards can use. Keys are what is stored on elements (and validated by
 * lib/canvas/schema.ts); the files are self-hosted by next/font at build time
 * (components/canvas/font-faces.ts) — no request goes to Google when a board is opened.
 */
export const FONTS = [
  { key: "inter", label: "Inter", category: "Sans" },
  { key: "poppins", label: "Poppins", category: "Sans" },
  { key: "montserrat", label: "Montserrat", category: "Sans" },
  { key: "roboto", label: "Roboto", category: "Sans" },
  { key: "open-sans", label: "Open Sans", category: "Sans" },
  { key: "lato", label: "Lato", category: "Sans" },
  { key: "nunito", label: "Nunito", category: "Sans" },
  { key: "raleway", label: "Raleway", category: "Sans" },
  { key: "space-grotesk", label: "Space Grotesk", category: "Sans" },
  { key: "playfair", label: "Playfair Display", category: "Serif" },
  { key: "dm-serif", label: "DM Serif Display", category: "Serif" },
  { key: "merriweather", label: "Merriweather", category: "Serif" },
  { key: "lora", label: "Lora", category: "Serif" },
  { key: "oswald", label: "Oswald", category: "Display" },
  { key: "bebas", label: "Bebas Neue", category: "Display" },
  { key: "archivo-black", label: "Archivo Black", category: "Display" },
  { key: "pacifico", label: "Pacifico", category: "Script" },
  { key: "dancing", label: "Dancing Script", category: "Script" },
  { key: "hind", label: "Hind (हिन्दी / मराठी)", category: "Indian" },
  { key: "noto-devanagari", label: "Noto Sans Devanagari", category: "Indian" },
] as const

export type FontKey = (typeof FONTS)[number]["key"]
export const FONT_KEYS = FONTS.map((f) => f.key) as [FontKey, ...FontKey[]]

/** Weights each font actually ships, so the weight picker never offers a fake bold. */
export const FONT_WEIGHTS: Record<FontKey, number[]> = {
  inter: [300, 400, 500, 600, 700, 800, 900],
  poppins: [300, 400, 500, 600, 700, 800, 900],
  montserrat: [300, 400, 500, 600, 700, 800, 900],
  roboto: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  "open-sans": [300, 400, 500, 600, 700, 800],
  lato: [300, 400, 700, 900],
  nunito: [300, 400, 500, 600, 700, 800, 900],
  raleway: [300, 400, 500, 600, 700, 800, 900],
  "space-grotesk": [300, 400, 500, 600, 700],
  playfair: [400, 500, 600, 700, 800, 900],
  "dm-serif": [400],
  merriweather: [300, 400, 700, 900],
  lora: [400, 500, 600, 700],
  oswald: [300, 400, 500, 600, 700],
  bebas: [400],
  "archivo-black": [400],
  pacifico: [400],
  dancing: [400, 500, 600, 700],
  hind: [300, 400, 500, 600, 700],
  "noto-devanagari": [300, 400, 500, 600, 700, 800, 900],
}

/** The weight closest to `wanted` that `font` actually ships (so switching fonts never fakes bold). */
export function nearestWeight(font: FontKey | number[], wanted: number): number {
  const ws = Array.isArray(font) ? (font.length ? font : [400]) : (FONT_WEIGHTS[font] ?? [400])
  return ws.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a), ws[0])
}

/** Ready-made text styles for the "Text" panel. */
export const TEXT_PRESETS = [
  { key: "title", label: "Title", type: "HEADING", data: { text: "Add a title", fontFamily: "montserrat", fontSize: 64, fontWeight: 800, lineHeight: 1.1 }, size: { width: 640, height: 90 } },
  { key: "subtitle", label: "Subtitle", type: "HEADING", data: { text: "Add a subtitle", fontFamily: "montserrat", fontSize: 36, fontWeight: 600, lineHeight: 1.2 }, size: { width: 520, height: 60 } },
  { key: "body", label: "Body text", type: "TEXT", data: { text: "Add body text", fontFamily: "inter", fontSize: 20, fontWeight: 400, lineHeight: 1.5 }, size: { width: 420, height: 120 } },
  { key: "caption", label: "Caption", type: "TEXT", data: { text: "Add a caption", fontFamily: "inter", fontSize: 14, fontWeight: 500, letterSpacing: 1, textTransform: "uppercase" }, size: { width: 300, height: 40 } },
  { key: "quote", label: "Quote", type: "TEXT", data: { text: "“A line worth remembering.”", fontFamily: "playfair", fontSize: 32, fontWeight: 500, italic: true, align: "center", lineHeight: 1.3 }, size: { width: 520, height: 120 } },
  { key: "script", label: "Script accent", type: "HEADING", data: { text: "Celebrate", fontFamily: "pacifico", fontSize: 56, fontWeight: 400 }, size: { width: 420, height: 90 } },
  { key: "poster", label: "Poster headline", type: "HEADING", data: { text: "BIG SALE", fontFamily: "bebas", fontSize: 120, fontWeight: 400, letterSpacing: 4 }, size: { width: 600, height: 140 } },
  { key: "hindi", label: "हिन्दी / मराठी", type: "HEADING", data: { text: "शुभ दीपावली", fontFamily: "hind", fontSize: 56, fontWeight: 700 }, size: { width: 520, height: 90 } },
] as const

/** Fixed-size designs: the common agency formats, at the size each platform wants. */
export const DESIGN_SIZES = [
  { key: "ig-post", label: "Instagram post", width: 1080, height: 1080 },
  { key: "ig-portrait", label: "Instagram portrait / carousel", width: 1080, height: 1350 },
  { key: "ig-story", label: "Instagram story / Reel cover", width: 1080, height: 1920 },
  { key: "fb-post", label: "Facebook post", width: 1200, height: 630 },
  { key: "li-post", label: "LinkedIn post", width: 1200, height: 627 },
  { key: "yt-thumb", label: "YouTube thumbnail", width: 1280, height: 720 },
  { key: "slide", label: "Presentation (16:9)", width: 1920, height: 1080 },
  { key: "ad-square", label: "Ad creative (square)", width: 1200, height: 1200 },
  { key: "poster-a4", label: "Poster (A4, 150 dpi)", width: 1240, height: 1754 },
] as const
