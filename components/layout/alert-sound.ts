"use client"

import { CUSTOM_SOUND_MAX_SECONDS, type AlertKind, type AlertTone } from "@/lib/notifications/preference-rules"

/**
 * Alert sounds for the reminder popup. Built-in tones are synthesised with the Web Audio
 * API — no sound files, no packages; a person's own uploaded sound is decoded and played
 * through the same volume control. Browsers only allow audio after the person has
 * interacted with the page, so the context is unlocked on the first click/key press.
 */

let ctx: AudioContext | null = null
let unlockBound = false

function context(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  return ctx
}

/** Call once on mount: the first click or key press anywhere enables sound. */
export function primeAlertSound() {
  if (unlockBound || typeof window === "undefined") return
  unlockBound = true
  const unlock = () => {
    void context()?.resume()
    window.removeEventListener("pointerdown", unlock)
    window.removeEventListener("keydown", unlock)
  }
  window.addEventListener("pointerdown", unlock)
  window.addEventListener("keydown", unlock)
}

/** One note into `out`: fast attack, held, then a clean release (no clicks). */
function note(ac: AudioContext, out: AudioNode, start: number, freq: number, length: number, volume: number, type: OscillatorType = "square") {
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01)
  gain.gain.setValueAtTime(volume, Math.max(start + 0.011, start + length - 0.04))
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain).connect(out)
  osc.start(start)
  osc.stop(start + length + 0.02)
}

/** A struck note that rings out and fades, like a bell. */
function strike(ac: AudioContext, out: AudioNode, start: number, freq: number, ring: number, volume: number) {
  for (const [ratio, level] of [[1, 1], [2.76, 0.45], [5.4, 0.2]] as const) {
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = "sine"
    osc.frequency.setValueAtTime(freq * ratio, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume * level, start + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + ring / ratio)
    osc.connect(gain).connect(out)
    osc.start(start)
    osc.stop(start + ring + 0.05)
  }
}

const TONES: Record<Exclude<AlertTone, "custom">, (ac: AudioContext, out: AudioNode, t: number) => void> = {
  // The two sounds the app always had — still the defaults.
  chime: (ac, out, t) => {
    note(ac, out, t, 880, 0.18, 0.45)
    note(ac, out, t + 0.22, 1319, 0.3, 0.45)
  },
  alarm: (ac, out, t) => {
    for (let burst = 0; burst < 3; burst++) {
      const b = t + burst * 0.62
      note(ac, out, b, 988, 0.16, 0.5)
      note(ac, out, b + 0.2, 1319, 0.16, 0.5)
      note(ac, out, b + 0.4, 988, 0.16, 0.5)
    }
  },
  bell: (ac, out, t) => {
    strike(ac, out, t, 880, 1.6, 0.6)
    strike(ac, out, t + 0.45, 880, 1.6, 0.6)
  },
  ping: (ac, out, t) => strike(ac, out, t, 1760, 0.5, 0.7),
  digital: (ac, out, t) => {
    for (let group = 0; group < 2; group++) {
      for (let i = 0; i < 4; i++) note(ac, out, t + group * 0.6 + i * 0.1, 2093, 0.06, 0.4)
    }
  },
  siren: (ac, out, t) => {
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = "sawtooth"
    osc.frequency.setValueAtTime(600, t)
    for (let i = 0; i < 2; i++) {
      osc.frequency.linearRampToValueAtTime(1400, t + i * 1.2 + 0.6)
      osc.frequency.linearRampToValueAtTime(600, t + i * 1.2 + 1.2)
    }
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.03)
    gain.gain.setValueAtTime(0.35, t + 2.3)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.4)
    osc.connect(gain).connect(out)
    osc.start(t)
    osc.stop(t + 2.45)
  },
  soft: (ac, out, t) => {
    note(ac, out, t, 523, 0.35, 0.3, "triangle")
    note(ac, out, t + 0.3, 659, 0.5, 0.3, "triangle")
  },
}

const FALLBACK: Record<AlertKind, Exclude<AlertTone, "custom">> = { normal: "chime", urgent: "alarm" }

/** Decoded uploads, by URL (the URL changes with every new upload). */
const decoded = new Map<string, Promise<AudioBuffer>>()
function load(ac: AudioContext, url: string) {
  let p = decoded.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`sound ${r.status}`)
        return r.arrayBuffer()
      })
      .then((buf) => ac.decodeAudioData(buf))
    p.catch(() => decoded.delete(url))
    decoded.set(url, p)
  }
  return p
}

/** The URL of a person's uploaded sound for one kind, versioned so a new upload is never stale. */
export const customSoundUrl = (kind: AlertKind, version: string) =>
  `/api/me/notification-sound?kind=${kind}&v=${encodeURIComponent(version)}`

export interface AlertSoundOptions {
  /** Which tone; defaults to chime (normal) / alarm (urgent). */
  tone?: AlertTone
  /** 0–100; defaults to 100. */
  volume?: number
  /** For tone "custom": where the uploaded file is. Without it, the default tone plays. */
  customUrl?: string | null
  /** A preview from settings: always plays, and doesn't count as the shared alert. */
  preview?: boolean
}

const DEDUPE_KEY = "alert-sound:last"

/**
 * Plays the alert for `kind` with the person's chosen tone and volume. Several open tabs
 * share one alert: whichever plays first claims it for a few seconds.
 */
export async function playAlertSound(kind: AlertKind = "normal", options: AlertSoundOptions = {}) {
  if (!options.preview) {
    try {
      const now = Date.now()
      const last = Number(localStorage.getItem(DEDUPE_KEY) ?? 0)
      if (now - last < 5_000) return
      localStorage.setItem(DEDUPE_KEY, String(now))
    } catch {
      /* no storage: just play */
    }
  }
  const ac = context()
  if (!ac) return
  if (ac.state === "suspended") {
    try {
      await ac.resume()
    } catch {
      return
    }
    // Still suspended means the browser wants a click first; TS narrowed `state` above.
    if ((ac.state as AudioContextState) !== "running") return
  }

  const volume = Math.min(100, Math.max(0, options.volume ?? 100)) / 100
  if (volume === 0) return
  const master = ac.createGain()
  master.gain.value = volume
  master.connect(ac.destination)

  const tone = options.tone ?? FALLBACK[kind]
  if (tone === "custom" && options.customUrl) {
    try {
      const buffer = await load(ac, options.customUrl)
      const src = ac.createBufferSource()
      src.buffer = buffer
      src.connect(master)
      const t = ac.currentTime + 0.02
      src.start(t)
      // A long upload never plays on and on.
      src.stop(t + Math.min(buffer.duration, CUSTOM_SOUND_MAX_SECONDS))
      return
    } catch {
      /* unreadable or gone: fall through to the built-in tone */
    }
  }
  const play = TONES[tone === "custom" ? FALLBACK[kind] : tone] ?? TONES[FALLBACK[kind]]
  play(ac, master, ac.currentTime + 0.02)
}

/** Duration in seconds of an audio file the person picked, or null if the browser can't play it. */
export async function audioDuration(file: Blob): Promise<number | null> {
  const ac = context()
  if (!ac) return null
  try {
    const buffer = await ac.decodeAudioData(await file.arrayBuffer())
    return buffer.duration
  } catch {
    return null
  }
}
