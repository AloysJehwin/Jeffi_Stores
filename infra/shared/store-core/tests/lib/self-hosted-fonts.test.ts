// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_THEME, FONT_CHOICES, googleFontsHref, normalizeTheme } from '@jeffi/site-blocks'
import { fontCssQuery, fontCssResponse, fontFileResponse, rewriteFontCss, selfHostedFontsHref } from '@/lib/site/self-hosted-fonts'

const GOOGLE_CSS = `/* latin */
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/inter/v18/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfAZ9hiA.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`

const cssRes = (body = GOOGLE_CSS) => new Response(body, { headers: { 'content-type': 'text/css; charset=utf-8' } })
const url = (q: string) => new URL(`https://shop.example.de/api/fonts/css?${q}`)
const query = (fontDisplay: string, fontBody: string) => googleFontsHref(normalizeTheme({ fontDisplay, fontBody })).split('?')[1]

afterEach(() => vi.unstubAllGlobals())

describe('selfHostedFontsHref', () => {
  it("is Google's stylesheet query on the store's own host", () => {
    const href = selfHostedFontsHref(DEFAULT_THEME)
    expect(decodeURIComponent(href)).toBe(`/api/fonts/css?${googleFontsHref(DEFAULT_THEME).split('?')[1]}`)
    // The proxy in front of the stores drops a query part with a bare semicolon.
    expect(href).not.toContain(';')
    expect(fontCssQuery(new URL(href, 'https://shop.example.de').searchParams)).not.toBeNull()
    expect(href).not.toMatch(/google/)
  })
})

describe('fontCssQuery', () => {
  it('takes the families googleFontsHref writes, nothing else', () => {
    expect(fontCssQuery(new URLSearchParams(query('Bebas Neue', 'Inter')))).toBe(query('Bebas Neue', 'Inter'))
    for (const bad of [
      'family=Comic+Sans:wght@400&display=swap',
      'family=Inter:wght@100&display=swap',
      'family=Inter&display=swap',
      `${query('Lora', 'Inter')}&text=abc`,
      'family=Inter:wght@400;500;600;700&display=block',
      '',
    ]) expect(fontCssQuery(new URLSearchParams(bad))).toBeNull()
  })
})

describe('fontCssResponse', () => {
  it('refuses an unknown family without asking Google', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect((await fontCssResponse(url('family=Comic+Sans:wght@400&display=swap'))).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("serves Google's stylesheet with no Google host left in it, and keeps it", async () => {
    const fetch = vi.fn(async () => cssRes())
    vi.stubGlobal('fetch', fetch)
    const res = await fontCssResponse(url(query('Oswald', 'Lato')))
    const body = await res.text()
    expect(res.headers.get('content-type')).toContain('text/css')
    expect(body).toContain('url(/api/fonts/file/s/inter/v18/')
    expect(body).not.toMatch(/google|gstatic/)
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
      'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Oswald:wght@400;500;600;700&display=swap'
    )
    await fontCssResponse(url(query('Oswald', 'Lato')))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refuses a third family, keeps two fonts in either order as one stylesheet, and keeps at most 50', async () => {
    vi.resetModules()
    const { fontCssResponse: get } = await import('@/lib/site/self-hosted-fonts')
    const fetch = vi.fn(async () => cssRes())
    vi.stubGlobal('fetch', fetch)
    expect((await get(url(`${query('Lora', 'Inter')}&family=Oswald:wght@400;500;600;700`))).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
    await get(url(query('Lora', 'Inter')))
    await get(url(query('Inter', 'Lora')))
    expect(fetch).toHaveBeenCalledTimes(1)
    const others = FONT_CHOICES.filter(f => f.name !== 'Inter' && f.name !== 'Lora')
    const pairs = others.flatMap(f => [query('Inter', f.name), query('Lora', f.name)]).slice(0, 50)
    for (const q of pairs) await get(url(q))
    await get(url(pairs[49]))
    expect(fetch).toHaveBeenCalledTimes(51)
    await get(url(query('Lora', 'Inter')))
    expect(fetch).toHaveBeenCalledTimes(52)
  })

  it('gives an empty stylesheet when Google cannot be reached or answers oddly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const down = await fontCssResponse(url(query('Cinzel', 'Jost')))
    expect(down.status).toBe(200)
    expect(down.headers.get('content-type')).toContain('text/css')
    expect(await down.text()).toBe('')
    vi.stubGlobal('fetch', vi.fn(async () => cssRes('@import url(https://evil.example/x.css);')))
    expect(await (await fontCssResponse(url(query('Marcellus', 'Rubik')))).text()).toBe('')
  })
})

describe('rewriteFontCss', () => {
  it('points the font files at this host and drops a sheet naming any other', () => {
    expect(rewriteFontCss(GOOGLE_CSS)).not.toContain('://')
    expect(rewriteFontCss('src: url(https://fonts.example.com/a.woff2)')).toBeNull()
  })
})

describe('fontFileResponse', () => {
  const PATH = ['s', 'inter', 'v18', 'UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfAZ9hiA.woff2']

  it('refuses any path that is not a woff2 file on Google’s font host', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const bad of [['..', 'etc', 'passwd'], ['s', 'inter', 'v18', 'a.ttf'], ['l', 'font'], ['s', 'Inter', 'v18', 'a.woff2'], []]) {
      expect((await fontFileResponse(bad)).status).toBe(400)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('passes a woff2 file through, cached for a year', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'font/woff2' } }))
    vi.stubGlobal('fetch', fetch)
    const res = await fontFileResponse(PATH)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('font/woff2')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`https://fonts.gstatic.com/${PATH.join('/')}`)
  })

  it('refuses another content type, an oversized file or a failed fetch', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })))
    expect((await fontFileResponse(PATH)).status).toBe(502)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { headers: { 'content-type': 'font/woff2', 'content-length': String(3 * 1024 * 1024) } })))
    expect((await fontFileResponse(PATH)).status).toBe(502)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('timeout'))))
    expect((await fontFileResponse(PATH)).status).toBe(502)
  })
})

describe('RootLayout picks the link', () => {
  it("a store in Europe links its own host, every other store keeps Google's", () => {
    const layout = readFileSync(join(__dirname, '..', '..', 'src', 'app-shell', 'RootLayout.tsx'), 'utf8')
    expect(layout).toContain('href={consentFirst ? selfHostedFontsHref(siteTheme) : googleFontsHref(siteTheme)}')
  })
})
