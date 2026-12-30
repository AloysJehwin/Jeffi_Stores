import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A page older than the release (a script file or a server action of its build is gone) loads itself again, once,
// after keeping what was typed and saving the open drafts; a second miss on the same page soon after is a real fault.
// A script or style file reloads only when the server names a newer release and nobody works on the page; else it is
// fetched once more. Both ways it shows are covered: on a click and on a page change.

const { savePlace, flushThisTab, inUse } = vi.hoisted(() => ({ savePlace: vi.fn(), flushThisTab: vi.fn(), inUse: { used: false, unsaved: false } }))
vi.mock('@/lib/client/keep-place', () => ({ savePlace }))
vi.mock('@/lib/client/live-refresh', () => ({ typedFields: () => ['typed field'], pageUsed: () => inUse.used, unsavedWork: () => inUse.unsaved }))
vi.mock('@/lib/client/draft-flush', () => ({ flushThisTab }))

const ORIGIN = 'https://shop.example.com'
const OWN = 'a1b2c3d'
// The release the server's health route names: a newer one unless a test says otherwise.
const server = { commit: 'e4f5a6b' }
const answer = (ok: boolean, commit: string) => ({ ok, headers: new Headers(), json: async () => ({ status: 'ok', commit }) })
const health = vi.fn(async () => answer(true, server.commit))
const stops: (() => void)[] = []
const reload = vi.fn()
const at = (pathname: string, search = '') => vi.stubGlobal('location', { href: `${ORIGIN}${pathname}${search}`, origin: ORIGIN, pathname, search, reload })

async function load() {
  vi.resetModules()
  return import('@/lib/client/release-skew')
}

async function watch() {
  const m = await load()
  stops.push(m.watchReleaseSkew())
  return m
}

/** Lets the watch's promises run: asking the server, saving drafts. */
async function settle() {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0)
}

/** A script or style file the way webpack's chunk loader adds it: the loader listens on the element itself. */
function chunk(tag: 'script' | 'link' = 'script', path = '/_next/static/chunks/dialog-9f.js') {
  const el = document.createElement(tag)
  const attr = tag === 'script' ? 'src' : 'href'
  // Never fetched or run: a data script, and a link without rel="stylesheet", which happy-dom would load itself.
  if (el instanceof HTMLScriptElement) el.type = 'application/json'
  el.setAttribute(attr, ORIGIN + path)
  const heard = vi.fn()
  el.onload = (e: Event) => heard(e.type)
  el.onerror = (e: Event | string) => heard(typeof e === 'string' ? e : e.type)
  document.head.appendChild(el)
  return {
    el,
    heard,
    fail: () => el.dispatchEvent(new Event('error')),
    /** What the watch added to fetch the file once more. */
    again: () => Array.from(document.head.querySelectorAll(tag)).find(x => x !== el && x.getAttribute(attr) === ORIGIN + path),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  reload.mockReset()
  savePlace.mockReset()
  flushThisTab.mockReset().mockResolvedValue(undefined)
  at('/admin/orders', '?status=open')
  vi.stubEnv('NEXT_PUBLIC_GIT_SHA', OWN)
  vi.stubEnv('JEFFI_APP', '')
  server.commit = 'e4f5a6b'
  inUse.used = inUse.unsaved = false
  health.mockClear()
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input).endsWith('/api/health') ? health() : new Response('ok'))))
})
afterEach(() => {
  stops.splice(0).forEach(stop => stop())
  document.head.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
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

describe('newerRelease', () => {
  it.each([
    ['admin', '/_admin/api/health'],
    ['controller', '/_controller/api/health'],
    ['business', '/_business/api/health'],
    ['storefront', '/api/health'],
    ['showcase', '/api/health'],
  ])('%s asks its own health route', async (app, path) => {
    vi.stubEnv('JEFFI_APP', app)
    const { newerRelease } = await load()
    expect(await newerRelease()).toBe(true)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(path)
  })

  it('names a newer release only when the server names another commit than the page', async () => {
    const { newerRelease } = await load()
    server.commit = OWN
    expect(await newerRelease()).toBe(false)
    server.commit = 'unknown'
    expect(await newerRelease()).toBe(false)
    server.commit = 'e4f5a6b'
    health.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await newerRelease()).toBe(false)
    health.mockResolvedValueOnce(answer(false, 'x'))
    expect(await newerRelease()).toBe(false)
    vi.stubEnv('NEXT_PUBLIC_GIT_SHA', '')
    expect(await newerRelease()).toBe(false)
  })
})

describe('watchReleaseSkew: a missing script or style file', () => {
  it('on a page change after a release, nobody working on the page: reloads quietly, and the loader never hears of it', async () => {
    await watch()
    const c = chunk()
    c.fail()
    await settle()
    expect(health).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(c.heard).not.toHaveBeenCalled()
    expect(c.again()).toBeUndefined()
  })

  it.each([
    ['somebody clicked something on it', { used: true, unsaved: false }],
    ['it holds unsaved work', { used: false, unsaved: true }],
  ])('on a click in a page in use (%s): fetches the file once more and the click goes on, without a reload', async (_, state) => {
    Object.assign(inUse, state)
    await watch()
    const c = chunk()
    c.fail()
    await settle()
    expect(reload).not.toHaveBeenCalled()
    expect(health).not.toHaveBeenCalled()
    expect(c.heard).not.toHaveBeenCalled()
    c.again()!.dispatchEvent(new Event('load'))
    await settle()
    expect(c.heard).toHaveBeenCalledWith('load')
    // A script that ran is taken out again: webpack looks scripts up by their address.
    expect(c.again()).toBeUndefined()
  })

  it('without a newer release (a weak connection): fetches it once more; when that fails too, the loader hears it', async () => {
    server.commit = OWN
    await watch()
    const c = chunk()
    c.fail()
    await settle()
    expect(health).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    c.again()!.dispatchEvent(new Event('error'))
    await settle()
    expect(c.heard).toHaveBeenCalledWith('error')
    expect(c.heard).toHaveBeenCalledTimes(1)
    expect(c.again()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(reload).not.toHaveBeenCalled()
  })

  it('a style file fetched once more stays in the page, so its styles apply', async () => {
    server.commit = OWN
    await watch()
    const c = chunk('link', '/_admin/_next/static/css/dialog.css')
    c.fail()
    await settle()
    c.again()!.dispatchEvent(new Event('load'))
    await settle()
    expect(c.heard).toHaveBeenCalledWith('load')
    expect(c.again()).toBeTruthy()
  })

  it('a reload the person stops (a leave-page prompt): fetches the file once more after all', async () => {
    await watch()
    const c = chunk()
    c.fail()
    await settle()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(c.again()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(c.again()).toBeTruthy()
  })
})

describe('watchReleaseSkew: a server action of the old build', () => {
  it.each([
    ['on a click', false],
    // The new page's own loader: a reload on the page before, a moment ago, does not hold it back.
    ['on a page change', true],
  ])('%s: holds back the "not found" answer while the page reloads', async (_, moved) => {
    if (moved) {
      sessionStorage.setItem('fault:release-reload', JSON.stringify({ path: '/admin/orders?status=open', at: Date.now() }))
      at('/admin/products')
    }
    const original = vi.fn(async () => new Response(null, { status: 404, headers: { 'x-nextjs-action-not-found': '1' } }))
    vi.stubGlobal('fetch', original)
    const { watchReleaseSkew } = await load()
    const stop = watchReleaseSkew()
    let answered = false
    const pending = window.fetch(moved ? '/admin/products' : '/admin/orders', { method: 'POST' }).then(r => {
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
