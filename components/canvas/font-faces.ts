import {
  Archivo_Black, Bebas_Neue, Dancing_Script, DM_Serif_Display, Hind, Inter, Lato, Lora, Merriweather, Montserrat, Noto_Sans_Devanagari,
  Nunito, Open_Sans, Oswald, Pacifico, Playfair_Display, Poppins, Raleway, Roboto, Space_Grotesk,
} from "next/font/google"
import type { FontKey } from "@/lib/canvas/fonts"

/**
 * Board fonts, downloaded and self-hosted by next/font at build time (no runtime calls to
 * Google). `preload: false`: a font's file is fetched only when a board actually uses it.
 * Put FONT_CLASSNAMES on the board's root so every @font-face is declared.
 */
const inter = Inter({ subsets: ["latin"], display: "swap", preload: false })
const poppins = Poppins({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700", "800", "900"], display: "swap", preload: false })
const montserrat = Montserrat({ subsets: ["latin"], display: "swap", preload: false })
const roboto = Roboto({ subsets: ["latin"], display: "swap", preload: false })
const openSans = Open_Sans({ subsets: ["latin"], display: "swap", preload: false })
const lato = Lato({ subsets: ["latin"], weight: ["300", "400", "700", "900"], display: "swap", preload: false })
const nunito = Nunito({ subsets: ["latin"], display: "swap", preload: false })
const raleway = Raleway({ subsets: ["latin"], display: "swap", preload: false })
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], display: "swap", preload: false })
const playfair = Playfair_Display({ subsets: ["latin"], display: "swap", preload: false })
const dmSerif = DM_Serif_Display({ subsets: ["latin"], weight: "400", display: "swap", preload: false })
const merriweather = Merriweather({ subsets: ["latin"], weight: ["300", "400", "700", "900"], display: "swap", preload: false })
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false })
const oswald = Oswald({ subsets: ["latin"], display: "swap", preload: false })
const bebas = Bebas_Neue({ subsets: ["latin"], weight: "400", display: "swap", preload: false })
const archivoBlack = Archivo_Black({ subsets: ["latin"], weight: "400", display: "swap", preload: false })
const pacifico = Pacifico({ subsets: ["latin"], weight: "400", display: "swap", preload: false })
const dancing = Dancing_Script({ subsets: ["latin"], display: "swap", preload: false })
const hind = Hind({ subsets: ["latin", "devanagari"], weight: ["300", "400", "500", "600", "700"], display: "swap", preload: false })
const notoDevanagari = Noto_Sans_Devanagari({ subsets: ["latin", "devanagari"], display: "swap", preload: false })

const FACES: Record<FontKey, { className: string; style: { fontFamily: string } }> = {
  inter, poppins, montserrat, roboto, "open-sans": openSans, lato, nunito, raleway, "space-grotesk": spaceGrotesk,
  playfair, "dm-serif": dmSerif, merriweather, lora, oswald, bebas, "archivo-black": archivoBlack, pacifico, dancing,
  hind, "noto-devanagari": notoDevanagari,
}

/** CSS font-family for a stored font: a built-in key or "gf:Family" (falls back to Inter). */
export const fontFamilyOf = (key?: string | null) =>
  key?.startsWith("gf:") ? `"gf-${key.slice(3)}", ${inter.style.fontFamily}` : (FACES[key as FontKey] ?? inter).style.fontFamily

/** Every font's class, for the board root so the @font-face rules are present. */
export const FONT_CLASSNAMES = Object.values(FACES).map((f) => f.className).join(" ")
