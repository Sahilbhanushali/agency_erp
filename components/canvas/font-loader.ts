"use client"

/**
 * Loads Google Fonts on demand, each family/weight/style at most once per page.
 *
 * Board fonts are stored as "gf:Family Name". The first item that uses one installs the CSS
 * for exactly that style; later items reuse it (the registry below), and on later
 * visits the browser's HTTP cache serves both the CSS and the font files, so nothing is
 * re-downloaded. Only styles a board actually uses are ever requested.
 */
const GF_PREFIX = "gf:"
const loaded = new Map<string, Promise<void>>()

export const isGoogleFont = (value?: string | null): value is string => !!value && value.startsWith(GF_PREFIX)
export const googleFamily = (value: string) => value.slice(GF_PREFIX.length)
export const googleFontValue = (family: string) => `${GF_PREFIX}${family}`

/**
 * Google fonts are registered under a namespaced family ("gf-Inter", previews "gfp-Inter"),
 * never under their real name: otherwise a Google "Inter" — or a preview subset holding only
 * the letters I-n-t-e-r — would override the self-hosted built-in Inter and garble its text.
 */
export const googleCssFamily = (family: string) => `gf-${family}`
const previewFamily = (family: string) => `gfp-${family}`

export const googleCss = (value: string) => `"${googleCssFamily(googleFamily(value))}", sans-serif`

/** Fetches Google's CSS (browser-cached for a day), renames the family, and installs it. */
async function install(href: string, family: string, as: string): Promise<boolean> {
  try {
    const res = await fetch(href, { referrerPolicy: "no-referrer", credentials: "omit" })
    if (!res.ok) return false
    const css = (await res.text()).replace(/font-family:\s*'[^']*'/g, `font-family: '${as.replace(/'/g, "")}'`)
    if (!css.includes(as)) return false
    const style = document.createElement("style")
    style.dataset.googleFont = family
    style.textContent = css
    document.head.appendChild(style)
    return true
  } catch {
    return false
  }
}

const cssUrl = (family: string, weight: number, italic: boolean, text?: string) =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:ital,wght@${italic ? 1 : 0},${weight}&display=swap${text ? `&text=${encodeURIComponent(text)}` : ""}`

/** Makes one style of a Google font available. Safe to call on every render. */
export function ensureGoogleFont(value: string, weight = 400, italic = false): Promise<void> {
  if (typeof document === "undefined" || !isGoogleFont(value)) return Promise.resolve()
  const family = googleFamily(value)
  const key = `${family}|${weight}|${italic ? 1 : 0}`
  let p = loaded.get(key)
  if (!p) {
    p = (async () => {
      // A style the family doesn't ship is refused by Google: fall back to regular upright.
      const ok = await install(cssUrl(family, weight, italic), family, googleCssFamily(family))
      if (!ok && (weight !== 400 || italic)) await ensureGoogleFont(value, 400, false)
      await document.fonts.load(`${italic ? "italic " : ""}${weight} 16px "${googleCssFamily(family)}"`).catch(() => undefined)
    })()
    loaded.set(key, p)
  }
  return p
}

/** A tiny request (only the letters of its own name) so the picker can preview hundreds of fonts. */
const previews = new Set<string>()
export function ensureFontPreview(family: string) {
  if (typeof document === "undefined" || previews.has(family)) return
  previews.add(family)
  void install(cssUrl(family, 400, false, family), family, previewFamily(family))
}

/** CSS font-family for a picker preview row. */
export const previewCss = (family: string) => `"${previewFamily(family)}", sans-serif`
