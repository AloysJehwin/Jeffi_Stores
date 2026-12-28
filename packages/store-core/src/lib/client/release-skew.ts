import { savePlace } from './keep-place'
import { typedFields } from './live-refresh'
import { flushThisTab } from './draft-flush'

// A page that stays open through a release still names the old build's script files and server actions, which the new
// pods don't have. Such a page loads itself again, once and quietly: typed text is put back (keep-place), open drafts
// are saved first (draft-flush). A second miss on the same page within GUARD_MS is no release: the fault page shows.

const GUARD_KEY = 'fault:release-reload'
const GUARD_MS = 60_000
/** Longest wait for open drafts to save before the reload. */
const FLUSH_MS = 2000
/** Still here this long after asking for the reload: the person kept the page (a leave-page prompt). */
const KEPT_MS = 3000
export const RELOAD_KEPT = 'fault:reload-kept'

const SKEW_RE =
  /Loading (?:CSS )?chunk [\w./-]+ failed|Failed to load chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Server Action "[^"]*" was not found on the server|Failed to find Server Action/i
/** This app's own build output: /_next/static, or under an app's asset prefix (/_admin/_next/static). */
const OWN_ASSET_RE = /^\/(?:_[a-z]+\/)?_next\/static\/(?:chunks|css)\//

/** Whether an error says the page is older than the server's release: a script chunk or a server action it names is gone. */
export function isReleaseSkew(err: unknown): boolean {
  if (!err) return false
  const e = err as { name?: unknown; message?: unknown }
  if (e.name === 'ChunkLoadError' || e.name === 'UnrecognizedActionError') return true
  const message = typeof err === 'string' ? err : typeof e.message === 'string' ? e.message : ''
  return SKEW_RE.test(message)
}

let underway = false

/** A reload for a release has been asked for and the page has not been kept. */
export const releaseReloadUnderway = (): boolean => underway

/** Loads the page again for a release; false when it would repeat itself on this page, when offline or without storage. */
export function reloadForRelease(now = Date.now()): boolean {
  if (typeof window === 'undefined') return false
  if (underway) return true
  if (navigator.onLine === false) return false
  const here = window.location.pathname + window.location.search
  try {
    const last = JSON.parse(sessionStorage.getItem(GUARD_KEY) ?? 'null') as { path?: unknown; at?: unknown } | null
    if (last?.path === here && typeof last.at === 'number' && now - last.at < GUARD_MS) return false
    sessionStorage.setItem(GUARD_KEY, JSON.stringify({ path: here, at: now }))
  } catch {
    return false
  }
  underway = true
  savePlace(typedFields())
  void Promise.race([flushThisTab(), new Promise(r => setTimeout(r, FLUSH_MS))]).finally(() => {
    window.location.reload()
    setTimeout(() => {
      underway = false
      window.dispatchEvent(new Event(RELOAD_KEPT))
    }, KEPT_MS)
  })
  return true
}

const kept = () => new Promise<void>(resolve => window.addEventListener(RELOAD_KEPT, () => resolve(), { once: true }))

/** Whether a failed resource load is this app's own script or style file. */
export function ownAssetFailed(target: EventTarget | null): boolean {
  const el = target as { tagName?: unknown; src?: unknown; href?: unknown } | null
  const tag = typeof el?.tagName === 'string' ? el.tagName : ''
  const raw = tag === 'SCRIPT' ? el?.src : tag === 'LINK' ? el?.href : null
  if (typeof raw !== 'string' || !raw) return false
  try {
    const url = new URL(raw, window.location.href)
    return url.origin === window.location.origin && OWN_ASSET_RE.test(url.pathname)
  } catch {
    return false
  }
}

/**
 * Reloads as soon as a script or style file of this build fails to load, before the error reaches a boundary and the
 * page under it is gone; and holds back a server action's "not found" answer while the page reloads, so its caller never
 * shows it. Returns the function that stops both.
 */
export function watchReleaseSkew(): () => void {
  if (typeof window === 'undefined') return () => {}
  const failed = (e: Event) => {
    if (e.target !== window && ownAssetFailed(e.target)) reloadForRelease()
  }
  window.addEventListener('error', failed, true)
  const original = window.fetch
  const watched: typeof fetch = async (input, init) => {
    const res = await original(input, init)
    if (res.headers.get('x-nextjs-action-not-found') === '1' && reloadForRelease()) await kept()
    return res
  }
  if (typeof original === 'function') window.fetch = watched
  return () => {
    window.removeEventListener('error', failed, true)
    if (window.fetch === watched) window.fetch = original
  }
}
