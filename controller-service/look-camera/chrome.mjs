// Chromium driven over its debugging pipe (no npm packages): one page at a time, opened at a phone's and a computer's
// width, pictures taken screen by screen, measured, and the browser closed. Every request outside the allowed hosts
// fails, both at name lookup (--host-resolver-rules) and in the page's network (Fetch).
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

export const SIZES = {
  phone: { width: 390, height: 844, mobile: true, most: 8 },
  computer: { width: 1280, height: 800, mobile: false, most: 6 },
}

const ARGS = [
  '--headless=new',
  '--remote-debugging-pipe',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-domain-reliability',
  '--disable-sync',
  '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication',
  '--metrics-recording-only',
  '--mute-audio',
  '--hide-scrollbars',
  '--force-color-profile=srgb',
  '--renderer-process-limit=1',
  '--js-flags=--max-old-space-size=128',
]

/** True when `url` is https on one of the hosts. */
export function hostAllowed(url, hosts) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Every name but the hosts fails to resolve inside the browser. */
export const resolverRules = hosts => `--host-resolver-rules=MAP * ~NOTFOUND${hosts.map(h => `, EXCLUDE ${h}`).join('')}`

/** Where each picture starts: one screen after another, the last one flush with the page's end, at most `most`. */
export function screenTops(height, screen, most) {
  if (height <= screen) return [0]
  const tops = []
  for (let top = 0; top < height - screen && tops.length < most; top += screen) tops.push(top)
  if (tops.length < most) tops.push(height - screen)
  return tops
}

// Animations end at once; fonts get three seconds.
const SETTLE = `(async () => {
  const s = document.createElement('style')
  s.textContent = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important}'
  document.head.appendChild(s)
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))])
})()`

// Scrolled to `top`, the pictures on screen loaded or given up on.
const SEEN = `(async top => {
  window.scrollTo(0, top)
  await new Promise(r => setTimeout(r, 200))
  const on = [...document.images].filter(i => { const b = i.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight })
  const loaded = on.map(i => i.complete ? 0 : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }) }))
  await Promise.race([Promise.all(loaded), new Promise(r => setTimeout(r, 2500))])
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
})`

// Per section (its block id): what runs past the screen's edge, text under 12 px and links or buttons under 32 px on
// a phone, pictures that did not load or are drawn much larger than they are.
export const MEASURE = `(() => {
  const vw = document.documentElement.clientWidth, phone = innerWidth < 600
  const clipped = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false }
  const sections = []
  for (const el of document.querySelectorAll('[data-code-section]')) {
    const b = el.getBoundingClientRect()
    const m = { id: el.id || '', top: Math.round(b.top + scrollY), height: Math.round(b.height), wide: 0, tiny: 0, small: 0, broken: 0, soft: 0 }
    for (const n of el.querySelectorAll('*')) {
      const r = n.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const cs = getComputedStyle(n)
      if (cs.visibility === 'hidden') continue
      if (r.right > vw + 2 && cs.position !== 'fixed' && !clipped(n)) m.wide++
      if (phone && parseFloat(cs.fontSize) < 12 && [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) m.tiny++
      if (phone && (n.tagName === 'A' || n.tagName === 'BUTTON') && (r.height < 32 || r.width < 32)) m.small++
      if (n.tagName === 'IMG') { if (n.complete && !n.naturalWidth) m.broken++; else if (n.naturalWidth && n.naturalWidth < r.width * 0.6) m.soft++ }
    }
    sections.push(m)
  }
  return { overflow: Math.max(0, document.documentElement.scrollWidth - vw), sections }
})()`

/** The DevTools protocol over the pipe: messages are JSON ended by a NUL. */
export class Pipe {
  constructor(write, read) {
    this.write = write
    this.n = 0
    this.waiting = new Map()
    this.handlers = new Map()
    this.dead = null
    const dec = new StringDecoder('utf8')
    let buf = ''
    // A browser that dies resets the pipe: what waits fails, nothing throws.
    read.on('error', err => this.close(err))
    write.on?.('error', err => this.close(err))
    read.on('data', chunk => {
      buf += dec.write(chunk)
      for (let i = buf.indexOf('\0'); i >= 0; i = buf.indexOf('\0')) {
        const text = buf.slice(0, i)
        buf = buf.slice(i + 1)
        try {
          this.got(JSON.parse(text))
        } catch {}
      }
    })
  }

  got(m) {
    if (m.id != null) {
      const w = this.waiting.get(m.id)
      if (!w) return
      this.waiting.delete(m.id)
      if (m.error) w.reject(new Error(m.error.message || 'the browser refused'))
      else w.resolve(m.result ?? {})
      return
    }
    for (const f of this.handlers.get(m.method) ?? []) f(m.params ?? {}, m.sessionId)
  }

  send(method, params = {}, sessionId) {
    if (this.dead) return Promise.reject(this.dead)
    const id = ++this.n
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.write.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0')
    })
  }

  on(method, f) {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), f])
    return () => this.handlers.set(method, (this.handlers.get(method) ?? []).filter(x => x !== f))
  }

  /** The browser is gone: everything waiting fails, and so does anything sent later. */
  close(err) {
    this.dead ??= err
    for (const w of this.waiting.values()) w.reject(err)
    this.waiting.clear()
  }
}

/**
 * Pictures of `url` at each size (JPEG, base64, screen by screen from the top), the page's height and what was
 * measured, plus the hosts the page asked for and did not get. Throws when the page does not open in time.
 */
export async function shoot({ url, allow, sizes = ['phone', 'computer'], maxHeight = 6000, timeoutMs = 60_000, chrome = '/usr/bin/chromium', sandbox = false }) {
  const dir = await mkdtemp(join(tmpdir(), 'look-'))
  const proc = spawn(chrome, [...ARGS, `--user-data-dir=${dir}`, resolverRules(allow), ...(sandbox ? [] : ['--no-sandbox', '--no-zygote']), 'about:blank'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  })
  const pipe = new Pipe(proc.stdio[3], proc.stdio[4])
  proc.on('exit', () => pipe.close(new Error('the browser closed')))
  proc.on('error', err => pipe.close(err))
  const blocked = new Set()
  const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs)
  try {
    const shots = []
    for (const name of sizes) shots.push(await shootAt(pipe, url, allow, SIZES[name], maxHeight, blocked))
    return { shots, blocked: [...blocked].slice(0, 10) }
  } finally {
    clearTimeout(timer)
    proc.kill('SIGKILL')
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function shootAt(pipe, url, allow, size, maxHeight, blocked) {
  const { targetId } = await pipe.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await pipe.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => pipe.send(method, params, sessionId)
  const offPaused = pipe.on('Fetch.requestPaused', (p, sid) => {
    if (sid !== sessionId) return
    const ok = hostAllowed(p.request.url, allow)
    if (!ok) {
      try {
        blocked.add(new URL(p.request.url).hostname)
      } catch {}
    }
    send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId: p.requestId } : { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
  })
  let loaded
  const offLoad = pipe.on('Page.loadEventFired', (_p, sid) => sid === sessionId && loaded?.())
  try {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const load = new Promise(r => (loaded = r))
    const nav = await send('Page.navigate', { url })
    if (nav.errorText) throw new Error(`the page did not open: ${nav.errorText}`)
    await load
    await send('Runtime.evaluate', { expression: SETTLE, awaitPromise: true })
    const h = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true })
    const height = Math.min(Number(h.result?.value) || size.height, maxHeight)
    const images = []
    for (const top of screenTops(height, size.height, size.most)) {
      await send('Runtime.evaluate', { expression: `${SEEN}(${top})`, awaitPromise: true })
      images.push((await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).data)
    }
    await send('Runtime.evaluate', { expression: 'window.scrollTo(0, 0)' })
    const m = await send('Runtime.evaluate', { expression: MEASURE, returnByValue: true })
    return { width: size.width, screen: size.height, height, images, measures: m.result?.value ?? { overflow: 0, sections: [] } }
  } finally {
    offPaused()
    offLoad()
    await pipe.send('Target.closeTarget', { targetId }).catch(() => {})
  }
}
