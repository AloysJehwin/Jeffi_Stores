// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { GET } from '@storefront/app/api/(public)/fonts/css/route'

const req = (q: string) => new Request(`http://localhost/api/fonts/css?${q}`)
const SHEET = "@font-face{font-family:'Inter';src:url(https://fonts.gstatic.com/s/inter/v18/abc.woff2) format('woff2')}"

afterEach(() => vi.unstubAllGlobals())

describe('GET /api/fonts/css', () => {
  it('refuses a family that is not a theme font', async () => {
    expect((await GET(req('family=Comic+Sans:wght@400&display=swap'))).status).toBe(400)
  })

  it('serves the stylesheet from this host, naming no Google host', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(SHEET, { headers: { 'content-type': 'text/css' } })))
    const res = await GET(req('family=Playfair+Display:wght@400;600;700&display=swap'))
    const body = await res.text()
    expect(res.status).toBe(200)
    expect(body).toContain('url(/api/fonts/file/s/inter/v18/abc.woff2)')
    expect(body).not.toMatch(/google|gstatic/)
  })

  it('answers an empty stylesheet when Google is out of reach', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const res = await GET(req('family=Space+Mono:wght@400;700&display=swap'))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('')
  })
})
