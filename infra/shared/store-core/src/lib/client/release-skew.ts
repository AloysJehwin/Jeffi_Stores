import { savePlace } from './keep-place'
import { pageUsed, typedFields, unsavedWork } from './live-refresh'
import { flushThisTab } from './draft-flush'

// A page that stays open through a release still names the old build's script files and server actions, which the new
// pods don't have. Such a page loads itself again, once and quietly: typed text is put back (keep-place), open drafts
// are saved first (draft-flush). A second miss on the same page within GUARD_MS is no release: the fault page shows.
// A gone server action always reloads (it can't work). A script or style file only when the server names a newer
// release and nobody works on the page; else the file is fetched once more, and if it still fails the page says it
// was updated, with Reload.

const GUARD_KEY = 'fault:release-reload'
const GUARD_MS = 60_000
/** Longest wait for open drafts to save before the reload. */
const FLUSH_MS = 2000
/** Still here this long after asking for the reload: the person kept the page (a leave-page prompt). */
const KEPT_MS = 3000
/** Longest wait for the server to name its release. */
const ASK_MS = 3000
export const RELOAD_KEPT = 'fault:reload-kept'

const CHUNK_RE =
  /Loading (?:CSS )?chunk [\w./-]+ failed|Failed to load chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i
const ACTION_RE = /Server Action "[^"]*" was not found on the server|Failed to find Server Action/i
/** This app's own build output: /_next/static, or under an app's asset prefix (/_admin/_next/static). */
const OWN_ASSET_RE = /^\/(?:_[a-z]+\/)?_next\/static\/(?:chunks|css)\//

/** Whether an error says the page is older than the server's release: a script chunk or a server action it names is gone. */
export function isReleaseSkew(err: unknown): boolean {
  if (!err) return false
  return (err as { name?: unknown }).name === 'ChunkLoadError' || CHUNK_RE.test(messageOf(err)) || isActionSkew(err)
}

const messageOf = (err: unknown) => {
  const m = (err as { message?: unknown } | null)?.message
  return typeof err === 'string' ? err : typeof m === 'string' ? m : ''
}
const isActionSkew = (err: unknown) => !!err && ((err as { name?: unknown }).name === 'UnrecognizedActionError' || ACTION_RE.test(messageOf(err)))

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

/** This app's own health route: the ingress gives /_<app>/ to that app (service-routing ASSET_PREFIX), /api/ to the storefront. */
const healthPath = () => {
  const app = process.env.JEFFI_APP
  return app === 'controller' || app === 'admin' || app === 'business' ? `/_${app}/api/health` : '/api/health'
}

/** Whether the server runs another release than this page (the commit its health route names); false when unknown. */
export async function newerRelease(): Promise<boolean> {
  const own = process.env.NEXT_PUBLIC_GIT_SHA
  if (!own) return false
  try {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ASK_MS) : undefined
    const res = await fetch(healthPath(), { cache: 'no-store', signal })
    const commit = res.ok ? ((await res.json()) as { commit?: unknown }).commit : null
    return typeof commit === 'string' && !!commit && commit !== 'unknown' && commit !== own
  } catch {
    return false
  }
}

/** A script or style file of this build failed: a quiet reload only for a newer release on a page nobody works on. */
export async function reloadForFile(): Promise<boolean> {
  if (underway) return true
  return !pageUsed() && !unsavedWork() && (await newerRelease()) && reloadForRelease()
}

/** The quiet reload for a release skew the page met; false when the page stays and says it was updated. */
export const reloadFor = async (err: unknown): Promise<boolean> => (isActionSkew(err) ? reloadForRelease() : reloadForFile())

/** What this watch loaded itself or handed back to the page's loader: never looked at twice. */
const seen = new WeakSet<EventTarget>()

/** Loads a failed script or style file once more, in a fresh element (a script element runs once); true when it came. */
function loadAgain(el: HTMLScriptElement | HTMLLinkElement): Promise<boolean> {
  const again = document.createElement(el.tagName === 'LINK' ? 'link' : 'script')
  for (const a of Array.from(el.attributes)) again.setAttribute(a.name, a.value)
  if (el.nonce) again.nonce = el.nonce
  seen.add(again)
  return new Promise(resolve => {
    // A style sheet stays to apply; a script has run (and webpack must not find it by its address later).
    again.onload = () => {
      if (again.tagName === 'SCRIPT') again.remove()
      resolve(true)
    }
    again.onerror = () => {
      again.remove()
      resolve(false)
    }
    if (el.isConnected) el.after(again)
    else document.head.append(again)
  })
}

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
 * Holds back the failure of a script or style file of this build from the page's loader until it is clear, before the
 * error reaches a boundary and the page under it is gone: a newer release reloads quietly; else the file is loaded
 * again and the loader hears that it came, or that it failed (then the boundary says the page was updated). Holds back a
 * server action's "not found" answer while the page reloads, so its caller never shows it. Returns the function that
 * stops both.
 */
export function watchReleaseSkew(): () => void {
  if (typeof window === 'undefined') return () => {}
  const failed = (e: Event) => {
    const el = e.target
    if (!el || el === window || seen.has(el) || !ownAssetFailed(el)) return
    e.stopImmediatePropagation()
    seen.add(el)
    void (async () => {
      // A reload the person stopped (a leave-page prompt) goes on as if it had not been asked for.
      if (await reloadForFile()) await kept()
      const came = await loadAgain(el as HTMLScriptElement | HTMLLinkElement)
      el.dispatchEvent(new Event(came ? 'load' : 'error'))
    })()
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
