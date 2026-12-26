// A store in Europe serves its theme's Google Fonts from its own host: a stylesheet linked from Google's servers hands
// every visitor's IP address to Google (LG München I, 3 O 17493/20). The storefront's public routes
// (api/(public)/fonts) call these; the business portal reaches the same routes, as every store /api path is the
// storefront's (lib/service-routing.ts). Families must be FONT_CHOICES; files are woff2 from Google's font host only.

import { FONT_CHOICES, googleFontsHref, type ThemeTokens } from '@jeffi/site-blocks'

export const FONT_CSS_PATH = '/api/fonts/css'
export const FONT_FILE_PATH = '/api/fonts/file'

const GOOGLE_CSS = 'https://fonts.googleapis.com/css2'
const GOOGLE_FILES = 'https://fonts.gstatic.com/'
// Google answers a browser's user agent with woff2; a bare server fetch would get TrueType.
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const FILE_PATH = /^s\/[a-z0-9]+\/v\d+\/[A-Za-z0-9_-]+\.woff2$/
// A theme has two fonts at most (googleFontsHref writes one or two families).
const MAX_FAMILIES = 2
const MAX_CSS_CHARS = 512 * 1024
const MAX_FILE_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 4000
const CSS_TTL_S = 86400
const CSS_CACHE_MAX = 50
const FILE_TTL_S = 31536000

/** The theme's stylesheet on the store's own host: googleFontsHref's query, on FONT_CSS_PATH. */
export function selfHostedFontsHref(theme: ThemeTokens): string {
  // Traefik drops a query part with a bare semicolon, so the weights' separators travel encoded.
  return googleFontsHref(theme).replace(GOOGLE_CSS, FONT_CSS_PATH).replaceAll(';', '%3B')
}

// `Name:wght@w;w` exactly as googleFontsHref writes it for a FONT_CHOICES font, else null.
function familyPart(raw: string): string | null {
  const f = FONT_CHOICES.find(x => raw === `${x.name}:wght@${x.weights}`)
  return f ? `family=${encodeURIComponent(f.name).replace(/%20/g, '+')}:wght@${f.weights}` : null
}

/** Google's query for a request's families, sorted so their order is one stylesheet; null when anything in it is not a theme font. */
export function fontCssQuery(params: URLSearchParams): string | null {
  if ([...params.keys()].some(k => k !== 'family' && k !== 'display') || (params.get('display') ?? 'swap') !== 'swap') return null
  const families = params.getAll('family')
  if (!families.length || families.length > MAX_FAMILIES) return null
  const parts = families.map(familyPart)
  return parts.every(Boolean) ? `${[...new Set(parts)].sort().join('&')}&display=swap` : null
}

/** Google's font file URLs pointed at FONT_FILE_PATH; null when any other absolute URL is left. */
export function rewriteFontCss(css: string): string | null {
  const out = css.split(GOOGLE_FILES).join(`${FONT_FILE_PATH}/`)
  return /:\/\//.test(out) ? null : out
}

const css = (body: string, maxAge: number) =>
  new Response(body, { headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': `public, max-age=${maxAge}` } })
const refused = () => new Response('Not a theme font', { status: 400, headers: { 'Cache-Control': 'no-store' } })
const cssCache = new Map<string, { body: string; expires: number }>()

// At most CSS_CACHE_MAX stylesheets: when full, the oldest goes (a Map keeps insertion order).
function keepCss(query: string, body: string) {
  cssCache.delete(query)
  const oldest = cssCache.keys().next().value
  if (cssCache.size >= CSS_CACHE_MAX && oldest !== undefined) cssCache.delete(oldest)
  cssCache.set(query, { body, expires: Date.now() + CSS_TTL_S * 1000 })
}

/** GET FONT_CSS_PATH: Google's stylesheet for theme fonts, served from this host; empty when Google can't be reached. */
export async function fontCssResponse(url: URL): Promise<Response> {
  const query = fontCssQuery(url.searchParams)
  if (!query) return refused()
  const hit = cssCache.get(query)
  if (hit && hit.expires > Date.now()) return css(hit.body, CSS_TTL_S)
  try {
    const res = await fetch(`${GOOGLE_CSS}?${query}`, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/css' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('text/css')) throw new Error(`fonts css ${res.status}`)
    const text = await res.text()
    const body = text.length <= MAX_CSS_CHARS ? rewriteFontCss(text) : null
    if (body === null) throw new Error('fonts css rejected')
    keepCss(query, body)
    return css(body, CSS_TTL_S)
  } catch {
    // The page shows its fallback font: a font never holds up a page. Short-lived, so the next visit tries again.
    return css('', 60)
  }
}

/** GET FONT_FILE_PATH/<path>: one woff2 file from Google's font host, cached for a year. */
export async function fontFileResponse(segments: string[]): Promise<Response> {
  const path = segments.join('/')
  if (!FILE_PATH.test(path)) return refused()
  try {
    const res = await fetch(`${GOOGLE_FILES}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    const length = Number(res.headers.get('content-length') ?? 0)
    if (!res.ok || res.headers.get('content-type') !== 'font/woff2' || length > MAX_FILE_BYTES) throw new Error(`font ${res.status}`)
    const body = await res.arrayBuffer()
    if (body.byteLength > MAX_FILE_BYTES) throw new Error('font too large')
    return new Response(body, {
      headers: { 'Content-Type': 'font/woff2', 'Cache-Control': `public, max-age=${FILE_TTL_S}, immutable` },
    })
  } catch {
    return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
