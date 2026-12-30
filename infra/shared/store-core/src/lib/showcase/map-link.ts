import { cleanMapPin } from './clean'
import type { ShowcaseBusiness, ShowcaseMapPin } from './types'

// A business's Google Maps link read as the place it points at, so its page can show that place on a map. Only
// Google's own map hosts over https; a short link (maps.app.goo.gl) or a listing's link (?cid=) is followed on the
// server a few hops, within a time limit, never into another host. Nothing is guessed: a link that names no place (a
// map view) gives no pin, and the page shows the address instead.

const GOOGLE = /^(?:www\.|maps\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/
const SHORT = /^(?:maps\.app\.goo\.gl|goo\.gl)$/
const HOPS = 4
const LIMIT_MS = 3000
const PAGE_BYTES = 400_000
const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)'

/** The link when it is https on one of Google's map hosts (goo.gl only under /maps). */
export function mapLink(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  if (SHORT.test(host)) return host === 'goo.gl' && !u.pathname.startsWith('/maps') ? null : u
  if (!GOOGLE.test(host)) return null
  return host.startsWith('maps.') || u.pathname === '/maps' || u.pathname.startsWith('/maps/') ? u : null
}

const at = (lat: string, lng: string, from: string): ShowcaseMapPin | null => {
  const [a, b] = [Number(lat), Number(lng)]
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && (a !== 0 || b !== 0) ? { from, lat: a, lng: b } : null
}
const named = (q: string, from: string): ShowcaseMapPin | null => {
  const s = q.replace(/\+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  return s ? { from, q: s } : null
}
const decoded = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
const exact = (p: ShowcaseMapPin | null): p is ShowcaseMapPin => typeof p?.lat === 'number'

/** The place a link names by itself, without following it: the place's own pin, a query, the map's centre on a place. */
export function pinFromUrl(u: URL, from: string): ShowcaseMapPin | null {
  const pin = u.href.match(new RegExp(`!3d${NUM}!4d${NUM}`))
  if (pin) return at(pin[1], pin[2], from)
  for (const k of ['q', 'query', 'destination', 'daddr', 'll']) {
    const v = u.searchParams.get(k)?.trim()
    if (!v) continue
    const c = v.match(COORDS)
    if (c) return at(c[1], c[2], from)
    if (k !== 'll') return named(v, from)
  }
  const search = u.pathname.match(/^\/maps\/search\/([^/@]+)/)
  if (search) return named(decoded(search[1]), from)
  const place = u.pathname.match(/^\/maps\/place\/([^/@]+)/)
  const centre = u.pathname.match(new RegExp(`/@${NUM},${NUM}`))
  if (place && centre) return at(centre[1], centre[2], from)
  return place ? named(decoded(place[1]), from) : null
}

/** A link worth following for the place's own coordinates: a short link, a listing's (?cid=, ftid=), a place page. */
const followable = (u: URL) => SHORT.test(u.hostname) || u.searchParams.has('cid') || u.searchParams.has('ftid') || u.pathname.startsWith('/maps/place/')

/** A place page's own map picture (og:image) has the place at its centre. */
function pinInPage(html: string, from: string): ShowcaseMapPin | null {
  const m = html.match(new RegExp(`staticmap\\?(?:[^"'\\s]*?&(?:amp;)?)?(?:center|markers)=${NUM}(?:%2C|,)${NUM}`))
  return m ? at(m[1], m[2], from) : null
}

async function head(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const dec = new TextDecoder()
  let out = ''
  while (out.length < PAGE_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    out += dec.decode(value, { stream: true })
  }
  reader.cancel().catch(() => {})
  return out
}

export interface ResolveOptions {
  fetch?: typeof fetch
  timeoutMs?: number
}

/** The pin a link names by itself, with no request: none while following it could find the place's own coordinates. */
export function readMapPin(link: string): ShowcaseMapPin | null {
  const u = mapLink(link)
  const pin = u && pinFromUrl(u, link)
  return u && pin && (exact(pin) || !followable(u)) ? pin : null
}

/**
 * The pin for a map link: its coordinates from the link, else from where it leads (a few hops, 3 s in all), else the
 * place it names by name; null when it names no place.
 */
export async function resolveMapPin(link: string, opts: ResolveOptions = {}): Promise<ShowcaseMapPin | null> {
  let u = mapLink(link)
  if (!u) return null
  let best = pinFromUrl(u, link)
  if (exact(best) || !followable(u)) return best
  const get = opts.fetch ?? fetch
  const signal = AbortSignal.timeout(opts.timeoutMs ?? LIMIT_MS)
  try {
    for (let hop = 0; hop < HOPS; hop++) {
      const res = await get(u.href, { redirect: 'manual', signal, headers: { accept: 'text/html', 'accept-language': 'en' } })
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!to) {
        const page = res.ok && /text\/html/i.test(res.headers.get('content-type') ?? '') ? pinInPage(await head(res), link) : null
        return page ?? best
      }
      await res.body?.cancel().catch(() => {})
      const next = new URL(to, u)
      // Google's cookie notice (a server in Europe) carries the place onward in `continue`; it is never asked itself.
      const onward = mapLink(next.hostname === 'consent.google.com' ? next.searchParams.get('continue') : next.href)
      if (!onward) return best
      const pin = pinFromUrl(onward, link)
      if (exact(pin)) return pin
      best = best ?? pin
      if (!followable(onward)) return best
      u = onward
    }
  } catch {
    return best
  }
  return best
}

/** The business with the pin for its map link: the one it has or `before` had for that link, else read from the link now. */
export async function withMapPin(b: ShowcaseBusiness, before?: ShowcaseBusiness | null, opts?: ResolveOptions): Promise<ShowcaseBusiness> {
  const link = b.mapUrl ?? ''
  if (!link) return b
  const pin = cleanMapPin(b.mapPin, link) ?? cleanMapPin(before?.mapPin, link) ?? (await resolveMapPin(link, opts).catch(() => null))
  return pin ? { ...b, mapPin: pin } : b
}
