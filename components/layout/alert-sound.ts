"use client"

/**
 * Loud alert tones for the reminder popup, synthesised with the Web Audio API — no sound
 * files, no packages. Browsers only allow audio after the person has interacted with the
 * page, so the context is unlocked on the first click/key press.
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

/** One bright beep: a square-wave tone with a fast attack, loud but clipped to stay clean. */
function beep(ac: AudioContext, start: number, freq: number, length: number, volume: number) {
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = "square"
  osc.frequency.setValueAtTime(freq, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01)
  gain.gain.setValueAtTime(volume, start + length - 0.04)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain).connect(ac.destination)
  osc.start(start)
  osc.stop(start + length + 0.02)
}

const DEDUPE_KEY = "alert-sound:last"

/**
 * Plays the alert. "urgent" is a three-burst alarm; "normal" a two-note chime.
 * Several open tabs share one alert: whichever plays first claims it for a few seconds.
 */
export async function playAlertSound(kind: "urgent" | "normal" = "normal") {
  try {
    const now = Date.now()
    const last = Number(localStorage.getItem(DEDUPE_KEY) ?? 0)
    if (now - last < 5_000) return
    localStorage.setItem(DEDUPE_KEY, String(now))
  } catch {
    /* no storage: just play */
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
  const t = ac.currentTime + 0.02
  if (kind === "urgent") {
    for (let burst = 0; burst < 3; burst++) {
      const b = t + burst * 0.62
      beep(ac, b, 988, 0.16, 0.5)
      beep(ac, b + 0.2, 1319, 0.16, 0.5)
      beep(ac, b + 0.4, 988, 0.16, 0.5)
    }
  } else {
    beep(ac, t, 880, 0.18, 0.45)
    beep(ac, t + 0.22, 1319, 0.3, 0.45)
  }
}
