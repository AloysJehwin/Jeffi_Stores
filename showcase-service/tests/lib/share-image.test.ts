// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The share card: size, theme colours and words from the business only, the first picture as a side image when it is a
// small JPEG/PNG, none otherwise. next/og is replaced by a recorder.

const og = vi.hoisted(() => ({ calls: [] as { el: any; opts: any }[] }))
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(el: unknown, opts: unknown) {
      og.calls.push({ el, opts })
    }
  },
}))

import { cardPicture, nameSize, shareImage, shareVersion } from '@showcase/lib/share-image'

const SITE = {
  updatedAt: '2026-11-24T10:00:00.000Z',
  business: { name: 'Latte Cafe', tagline: 'Slow coffee', profession: 'Cafe', city: 'Pune', state: 'MH', phone: '+91 98765 43210', email: 'a@b.in', address: '12 MG Road' },
  content: { services: [], pictures: [] },
  theme: { primary: '#336699', accent: '#ff8800' },
} as any

const text = (el: any): string => (typeof el === 'string' ? el : Array.isArray(el) ? el.map(text).join('|') : el && typeof el === 'object' ? text(el.props?.children) : '')
const imgs = (el: any): string[] => (Array.isArray(el) ? el.flatMap(imgs) : el && typeof el === 'object' ? [...(el.type === 'img' ? [el.props.src] : []), ...imgs(el.props?.children)] : [])
const MARK = 'data:image/svg+xml'
// A photo or logo, as opposed to the drawn mark.
const hasImg = (el: any) => imgs(el).some(src => !src.startsWith(MARK))
const hasMark = (el: any) => imgs(el).some(src => src.startsWith(MARK)) && text(el).includes('La')

describe('share image', () => {
  beforeEach(() => {
    og.calls.length = 0
  })
  afterEach(() => vi.unstubAllGlobals())

  it('versions by the site row and shrinks long names', () => {
    expect(shareVersion(SITE)).toBe(String(Date.parse(SITE.updatedAt)))
    expect(nameSize('Cafe')).toBeGreaterThan(nameSize('A very long business name indeed, truly long'))
  })

  it('draws the name, line and area at 1200x630 with the given cache header and no contact details', async () => {
    await shareImage(SITE, 'https://x.in', 'no-store')
    const { el, opts } = og.calls[0]
    expect(opts).toMatchObject({ width: 1200, height: 630, headers: { 'Cache-Control': 'no-store' } })
    const t = text(el)
    expect(t).toContain('Latte Cafe')
    expect(t).toContain('Slow coffee')
    expect(t).toContain('Pune')
    expect(t).not.toMatch(/98765|a@b\.in|MG Road/)
    expect(JSON.stringify(el)).toContain('#ff8800')
    expect(hasImg(el)).toBe(false)
    expect(hasMark(el)).toBe(true)
  })

  it('puts their logo above the words when it can be drawn; a logo that cannot leaves the place empty, never the mark', async () => {
    const file = (type: string) => ({ ok: true, headers: new Headers({ 'content-type': type }), arrayBuffer: async () => new ArrayBuffer(10) })
    const fetchMock = vi.fn().mockResolvedValue(file('image/png'))
    vi.stubGlobal('fetch', fetchMock)
    const withLogo = { ...SITE, business: { ...SITE.business, logo: 'https://cdn.x.in/logo.png' } }
    await shareImage(withLogo, 'https://x.in', 'public')
    expect(imgs(og.calls[0].el)).toEqual([expect.stringMatching(/^data:image\/png;base64,/)])
    fetchMock.mockResolvedValue(file('image/svg+xml'))
    await shareImage(withLogo, 'https://x.in', 'public')
    expect(imgs(og.calls[1].el)).toEqual([])
  })

  it('puts a small JPEG first picture beside the words, and skips other pictures', async () => {
    const png = (type: string, len = 10) => ({ ok: true, headers: new Headers({ 'content-type': type }), arrayBuffer: async () => new ArrayBuffer(len) })
    const fetchMock = vi.fn().mockResolvedValue(png('image/jpeg'))
    vi.stubGlobal('fetch', fetchMock)
    const withPic = { ...SITE, content: { services: [], pictures: [{ image: 'https://cdn.x.in/a.jpg' }] } }
    await shareImage(withPic, 'https://x.in', 'public')
    expect(hasImg(og.calls[0].el)).toBe(true)
    fetchMock.mockResolvedValue(png('image/webp'))
    await shareImage(withPic, 'https://x.in', 'public')
    expect(hasImg(og.calls[1].el)).toBe(false)
  })

  it('cardPicture refuses plain http, failures and oversized files, and resolves site-relative paths', async () => {
    const ok = (len: number) => ({ ok: true, headers: new Headers({ 'content-type': 'image/png' }), arrayBuffer: async () => new ArrayBuffer(len) })
    const fetchMock = vi.fn().mockResolvedValue(ok(5))
    vi.stubGlobal('fetch', fetchMock)
    expect(await cardPicture('http://cdn.x.in/a.png', 'https://x.in')).toBeNull()
    expect(await cardPicture('/img/a.png', 'https://x.in')).toMatch(/^data:image\/png;base64,/)
    expect(fetchMock.mock.calls[0][0]).toBe('https://x.in/img/a.png')
    fetchMock.mockResolvedValue(ok(4_000_000))
    expect(await cardPicture('https://cdn.x.in/big.png', 'https://x.in')).toBeNull()
    fetchMock.mockRejectedValue(new Error('down'))
    expect(await cardPicture('https://cdn.x.in/a.png', 'https://x.in')).toBeNull()
    expect(await cardPicture(null, 'https://x.in')).toBeNull()
  })
})
