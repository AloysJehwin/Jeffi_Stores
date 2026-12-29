// The hand-over between the page a link opened (admin/open) and the admin tabs and app windows already open, on one
// BroadcastChannel per site: the page asks, each free one answers, the one most likely in use shows the link.

import { openTarget, takesLinks } from '@/lib/admin/open-link'
import { pageUsed, unsavedWork } from '@/lib/client/live-refresh'

export const OPEN_CHANNEL = 'admin-open'

type Here = { kind: 'here'; id: string; tab: string; seen: number; app: boolean; busy: boolean; visible: boolean }

export interface ChannelLike {
  postMessage(message: unknown): void
  close(): void
  onmessage: ((event: { data: any }) => void) | null
}

const channel = (): ChannelLike | null => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OPEN_CHANNEL))
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
// Somebody works here: changes not saved, or more done on the page than reading (most forms have no leave guard).
const busy = () => pageUsed() || unsavedWork()

/** The installed app's own window, not a browser tab. */
export const inApp = () =>
  typeof matchMedia !== 'undefined' && ['standalone', 'window-controls-overlay', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches)

/** Leaves this page for `to`, without a step back to it. */
export const replaceWith = (to: string) => window.location.replace(to)

/** Who showed the page, and whether it is on screen (then the tab the link opened can go). */
export type Taken = { by: 'app' | 'tab'; visible: boolean } | null

/** Asks the admins open on this site to show `to`; resolves with who took it, or null when none did. `tabs: false`:
 * only an app window may take it (on a phone the person would have to go and find the other tab). */
export function handOff(
  to: string,
  { tabs = true, signal, open = channel, ask = 350, take = 1500 }: { tabs?: boolean; signal?: AbortSignal; open?: () => ChannelLike | null; ask?: number; take?: number } = {}
): Promise<Taken> {
  const ch = open()
  if (!ch) return Promise.resolve(null)
  const id = uid()
  const answers: Here[] = []
  let chosen: Here | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  return new Promise<Taken>(resolve => {
    const end = (r: Taken) => {
      clearTimeout(timer)
      ch.onmessage = null
      ch.close()
      resolve(r)
    }
    signal?.addEventListener('abort', () => end(null), { once: true })
    ch.onmessage = ({ data: m }) => {
      if (!m || m.id !== id) return
      if (m.kind === 'here' && typeof m.tab === 'string') answers.push(m)
      else if (m.kind === 'taken' && chosen && m.tab === chosen.tab) end({ by: chosen.app ? 'app' : 'tab', visible: !!chosen.visible })
    }
    ch.postMessage({ kind: 'ask', id })
    timer = setTimeout(() => {
      if (signal?.aborted) return
      // An app window first, then one on screen or last in front; never one with unsaved work.
      chosen = answers.filter(a => !a.busy && (a.app || tabs)).sort((a, b) => Number(b.app) - Number(a.app) || b.seen - a.seen)[0] ?? null
      if (!chosen) return end(null)
      ch.postMessage({ kind: 'go', id, tab: chosen.tab, to })
      timer = setTimeout(() => end(null), take)
    }, ask)
  })
}

/** Lets this admin take links from the hand-over page: it answers while free and shows the page when chosen. */
export function takeHandoffs(navigate: (to: string) => void, { open = channel }: { open?: () => ChannelLike | null } = {}): () => void {
  const ch = open()
  if (!ch) return () => {}
  const tab = uid()
  let seen = document.visibilityState === 'visible' ? Date.now() : 0
  const front = () => {
    if (document.visibilityState === 'visible') seen = Date.now()
  }
  window.addEventListener('focus', front)
  document.addEventListener('visibilitychange', front)
  ch.onmessage = ({ data: m }) => {
    // Never the hand-over page itself, the sign-in page or the offline page.
    if (!m || typeof m.id !== 'string' || !takesLinks(window.location.pathname)) return
    if (m.kind === 'ask') {
      const visible = document.visibilityState === 'visible'
      ch.postMessage({ kind: 'here', id: m.id, tab, seen: visible ? Date.now() : seen, app: inApp(), busy: busy(), visible })
      return
    }
    if (m.kind !== 'go' || m.tab !== tab || busy()) return
    const to = openTarget(m.to, window.location.origin)
    if (!to) return
    navigate(to)
    ch.postMessage({ kind: 'taken', id: m.id, tab })
  }
  return () => {
    ch.onmessage = null
    ch.close()
    window.removeEventListener('focus', front)
    document.removeEventListener('visibilitychange', front)
  }
}
