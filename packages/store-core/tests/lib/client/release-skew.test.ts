import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A page older than the release (a script file or a server action of its build is gone) loads itself again, once,
// after keeping what was typed and saving the open drafts; a second miss on the same page soon after is a real fault.

const { savePlace, flushThisTab } = vi.hoisted(() => ({ savePlace: vi.fn(), flushThisTab: vi.fn() }))
vi.mock('@/lib/client/keep-place', () => ({ savePlace }))
vi.mock('@/lib/client/live-refresh', () => ({ typedFields: () => ['typed field'] }))
vi.mock('@/lib/client/draft-flush', () => ({ flushThisTab }))

const ORIGIN = 'https://shop.example.com'
const reload = vi.fn()
const at = (pathname: string, search = '') => vi.stubGlobal('location', { href: `${ORIGIN}${pathname}${search}`, origin: ORIGIN, pathname, search, reload })

async function load() {
  vi.resetModules()
  return import('@/lib/client/release-skew')
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  reload.mockReset()
  savePlace.mockReset()
  flushThisTab.mockReset().mockResolvedValue(undefined)
  at('/admin/orders', '?status=open')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (navigator as { onLine?: boolean }).onLine
})

describe('isReleaseSkew', () => {
  it.each([
    [{ name: 'ChunkLoadError', message: 'Loading chunk 812 failed.' }],
    [new Error('Loading chunk app/admin/orders/page failed. (missing: https://shop.example.com/_admin/_next/static/chunks/812.js)')],
    [new Error('Loading CSS chunk 31 failed.')],
    [new TypeError('Failed to fetch dynamically imported module: https://shop.example.com/_next/static/chunks/a.js')],
    [new TypeError('Importing a module script failed.')],
    [{ name: 'UnrecognizedActionError', message: 'x' }],
    [new Error('Server Action "7f3a9c" was not found on the server.')],
    [new Error('Failed to find Server Action "7f3a9c". This request might be from an older or newer deployment.')],
  ])('knows %s', err => {
    return load().then(m => expect(m.isReleaseSkew(err)).toBe(true))
  })

  it.each([[new TypeError("Cannot read properties of undefined (reading 'map')")], [null], ['boom'], [{ message: 42 }]])('leaves %s to the fault page', async err => {
    const { isReleaseSkew } = await load()
    expect(isReleaseSkew(err)).toBe(false)
  })
})

describe('reloadForRelease', () => {
  it('keeps what was typed, saves open drafts, then reloads', async () => {
    const { reloadForRelease, releaseReloadUnderway } = await load()
    expect(reloadForRelease()).toBe(true)
    expect(savePlace).toHaveBeenCalledWith(['typed field'])
    expect(flushThisTab).toHaveBeenCalledTimes(1)
    expect(releaseReloadUnderway()).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('waits at most two seconds for a draft that does not finish saving', async () => {
    flushThisTab.mockReturnValue(new Promise(() => {}))
    const { reloadForRelease } = await load()
    reloadForRelease()
    await vi.advanceTimersByTimeAsync(1999)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('asks once while a reload is under way', async () => {
    const { reloadForRelease } = await load()
    expect(reloadForRelease()).toBe(true)
    expect(reloadForRelease()).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does not repeat on the same page within a minute, so it can never loop', async () => {
    const t0 = 1_800_000_000_000
    expect((await load()).reloadForRelease(t0)).toBe(true)
    // The reloaded page fails the same way: a fresh module, the same tab's storage.
    expect((await load()).reloadForRelease(t0 + 30_000)).toBe(false)
    expect((await load()).reloadForRelease(t0 + 61_000)).toBe(true)
  })

  it('another page of the same tab may reload', async () => {
    const t0 = 1_800_000_000_000
    expect((await load()).reloadForRelease(t0)).toBe(true)
    at('/admin/products')
    expect((await load()).reloadForRelease(t0 + 1000)).toBe(true)
  })

  it('does nothing offline or without storage', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    expect((await load()).reloadForRelease()).toBe(false)
    delete (navigator as { onLine?: boolean }).onLine
    const off = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('storage off')
    })
    expect((await load()).reloadForRelease()).toBe(false)
    off.mockRestore()
    await vi.advanceTimersByTimeAsync(5000)
    expect(reload).not.toHaveBeenCalled()
    expect(savePlace).not.toHaveBeenCalled()
  })

  it('says so when the person keeps the page (a leave-page prompt)', async () => {
    const { reloadForRelease, releaseReloadUnderway, RELOAD_KEPT } = await load()
    const kept = vi.fn()
    window.addEventListener(RELOAD_KEPT, kept)
    reloadForRelease()
    await vi.advanceTimersByTimeAsync(2999)
    expect(kept).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(kept).toHaveBeenCalledTimes(1)
    expect(releaseReloadUnderway()).toBe(false)
    window.removeEventListener(RELOAD_KEPT, kept)
  })
})

describe('ownAssetFailed', () => {
  const el = (tagName: string, url: { src?: string; href?: string }) => ({ tagName, ...url }) as unknown as EventTarget

  it.each([
    ['SCRIPT', { src: '/_next/static/chunks/app/page-1a2b.js' }, true],
    ['SCRIPT', { src: `${ORIGIN}/_admin/_next/static/chunks/812.js` }, true],
    ['LINK', { href: '/_controller/_next/static/css/app.css' }, true],
    ['SCRIPT', { src: 'https://cdn.example.net/_next/static/chunks/812.js' }, false],
    ['SCRIPT', { src: 'https://www.googletagmanager.com/gtag/js?id=G-1' }, false],
    ['IMG', { src: '/_next/static/media/logo.png' }, false],
    ['SCRIPT', { src: '' }, false],
  ])('%s %o is ours: %s', async (tag, url, ours) => {
    const { ownAssetFailed } = await load()
    expect(ownAssetFailed(el(tag, url))).toBe(ours)
  })
})

describe('watchReleaseSkew', () => {
  it('reloads when one of our script files fails to load', async () => {
    const { watchReleaseSkew } = await load()
    const stop = watchReleaseSkew()
    // Not a real fetch: the test's DOM loads no scripts, so the address is set on the element only.
    const script = document.createElement('script')
    script.type = 'application/json'
    Object.defineProperty(script, 'src', { value: `${ORIGIN}/_next/static/chunks/gone.js` })
    document.head.appendChild(script)
    script.dispatchEvent(new Event('error'))
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledTimes(1)
    stop()
    script.remove()
  })

  it('holds back a server action\'s "not found" answer while the page reloads', async () => {
    const original = vi.fn(async () => new Response(null, { status: 404, headers: { 'x-nextjs-action-not-found': '1' } }))
    vi.stubGlobal('fetch', original)
    const { watchReleaseSkew } = await load()
    const stop = watchReleaseSkew()
    let answered = false
    const pending = window.fetch('/admin/orders', { method: 'POST' }).then(r => {
      answered = true
      return r
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(answered).toBe(false)
    // Kept on the page: the caller gets the answer after all.
    await vi.advanceTimersByTimeAsync(3000)
    expect((await pending).status).toBe(404)
    stop()
    expect(window.fetch).toBe(original)
  })

  it('passes every other answer straight through', async () => {
    const original = vi.fn(async () => new Response('ok', { status: 200 }))
    vi.stubGlobal('fetch', original)
    const { watchReleaseSkew } = await load()
    const stop = watchReleaseSkew()
    expect((await window.fetch('/api/x')).status).toBe(200)
    expect(reload).not.toHaveBeenCalled()
    stop()
  })
})
