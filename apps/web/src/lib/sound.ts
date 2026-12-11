/**
 * A short two-note chime made with the Web Audio API (no audio file to ship). Browsers only allow sound
 * after the user has interacted with the page; until then this silently does nothing.
 */
let ctx: AudioContext | null = null

function context(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null
  ctx ??= new AudioContext()
  return ctx
}

/** Call from a user gesture (click/keypress) so later chimes are allowed to play. */
export function unlockSound() {
  const c = context()
  if (c && c.state === "suspended") void c.resume().catch(() => undefined)
}

export function playChime() {
  const c = context()
  if (!c || c.state !== "running") return
  const start = c.currentTime
  for (const [i, freq] of [880, 1318.5].entries()) {
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = "sine"
    osc.frequency.value = freq
    const t = start + i * 0.18
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45)
    osc.connect(gain).connect(c.destination)
    osc.start(t)
    osc.stop(t + 0.5)
  }
}

const SOUND_KEY = "spera-tea:sound"

/** This browser's own choice, or null if the user never chose (then the system default applies). */
export function soundPreference(): boolean | null {
  try {
    const v = localStorage.getItem(SOUND_KEY)
    return v === "on" ? true : v === "off" ? false : null
  } catch {
    return null
  }
}

/** Whether to chime: the user's choice in this browser, else the admin's system-wide default. */
export function soundEnabled(systemDefault = true): boolean {
  return soundPreference() ?? systemDefault
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off")
  } catch {
    // Storage blocked: the preference just isn't remembered.
  }
}
