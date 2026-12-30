import { useSyncExternalStore } from 'react'

const KEY = 'wa-alerts-muted'
const subs = new Set<() => void>()

export function isMuted(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setMuted(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    /* storage blocked */
  }
  subs.forEach(fn => fn())
}

const subscribe = (fn: () => void) => {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}

export const useAlertsMuted = (): boolean => useSyncExternalStore(subscribe, isMuted, () => false)

let ctx: AudioContext | null = null

/** A soft two-tone blip (~200 ms) from the Web Audio API; silent where audio is unavailable or blocked. */
export function playBlip(): void {
  try {
    const AC: typeof AudioContext | undefined = typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as any).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume?.()
    const t0 = ctx.currentTime
    ;[[880, 0], [1175, 0.1]].forEach(([freq, at]) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t0 + at)
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.1)
      osc.connect(gain)
      gain.connect(ctx!.destination)
      osc.start(t0 + at)
      osc.stop(t0 + at + 0.1)
    })
  } catch {
    /* audio blocked */
  }
}
