import type { TourProgress, TourStatus } from '@/lib/admin/tours/types'

// Glue between the shell's pieces: the help button asks PageTour to start, Restart all tells it progress was reset.
export const TOUR_START_EVENT = 'admin-tour:start'
export const TOUR_RESET_EVENT = 'admin-tour:reset'
export const startPageTour = () => window.dispatchEvent(new Event(TOUR_START_EVENT))

const URL = '/api/admin/tours'

export interface TourMeta {
  progress: TourProgress
  autoStart: boolean
}

// A failed call is never shown: no tour starts by itself, the Page tour button still works.
export async function fetchTourMeta(): Promise<TourMeta | null> {
  try {
    const r = await fetch(URL, { credentials: 'same-origin' })
    if (!r.ok) return null
    const j = await r.json()
    return { progress: j.progress ?? {}, autoStart: j.autoStart === true }
  } catch {
    return null
  }
}

export async function saveTourStatus(tourId: string, version: number, status: TourStatus): Promise<void> {
  try {
    await fetch(URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tourId, version, status }),
    })
  } catch {
    /* never blocks the app */
  }
}

export async function resetTours(): Promise<boolean> {
  try {
    const r = await fetch(URL, { method: 'DELETE', credentials: 'same-origin' })
    if (r.ok) window.dispatchEvent(new Event(TOUR_RESET_EVENT))
    return r.ok
  } catch {
    return false
  }
}

const shown = (el: Element) => {
  const r = el.getBoundingClientRect()
  return el.getClientRects().length > 0 && r.width > 0 && r.height > 0
}

/** The first visible element carrying data-tour="name" (a part may render a phone and a desktop copy). */
export function findTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-tour]')) {
    if (el.getAttribute('data-tour') === name && shown(el)) return el
  }
  return null
}

export function presentTargets(names: string[]): Set<string> {
  return new Set(names.filter(n => findTarget(n)))
}

/**
 * Waits for the page to settle: at least minMs, then until every target is there or maxMs has passed.
 * With firstMs, a page that has shown none of its targets yet (still loading) gets until firstMs.
 */
export function waitForTargets(
  names: string[],
  opts: { minMs: number; maxMs: number; firstMs?: number; signal?: { cancelled: boolean } }
): Promise<Set<string>> {
  const started = Date.now()
  const all = new Set(names).size
  return new Promise(resolve => {
    const tick = () => {
      const elapsed = Date.now() - started
      const found = presentTargets(names)
      const done =
        (elapsed >= opts.minMs && found.size === all) ||
        (elapsed >= opts.maxMs && (found.size > 0 || elapsed >= (opts.firstMs ?? opts.maxMs)))
      if (opts.signal?.cancelled || done) return resolve(found)
      setTimeout(tick, 120)
    }
    setTimeout(tick, Math.min(120, opts.minMs))
  })
}
