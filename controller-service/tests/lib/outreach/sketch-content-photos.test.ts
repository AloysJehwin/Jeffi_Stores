// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The sketch's pictures: every place is looked for at the same time and each picture is saved as it lands. A place stock
// left empty gets one made on the site's budget (at most 3 per site ever, each counted first), else a stock photo meant
// for another place. Nothing is saved over a list the search did not write itself; the worn design is drawn again.

const h = vi.hoisted(() => ({
  stock: vi.fn(),
  pictureFor: vi.fn(),
  funded: [] as { site: string }[],
  inFunded: false,
  left: 10,
  refit: vi.fn(async (_site: { id: string }) => false),
  made: 0,
  countFails: false,
  /** The site's pictures as the database holds them, whether more are marked as coming, and every list a search saved. */
  stored: null as any[] | null,
  going: false,
  saves: [] as any[][],
}))
vi.mock('@/lib/ai/stock', () => ({ seedOf: () => 7, stockPicture: h.stock, pictureFor: h.pictureFor }))
vi.mock('@/lib/ai/billing', () => ({ platformFunding: () => (h.inFunded ? { remainingInr: 10, spentInr: 0 } : undefined) }))
vi.mock('@controller/lib/showcase-builder/budget', () => ({
  left: async () => h.left,
  buildLeftOf: () => h.left,
  BUILD_STEP_INR: { words: 10, pictures: 12, check: 2 },
  siteFunded: async (site: { id: string }, fn: () => Promise<unknown>) => {
    h.funded.push({ site: site.id })
    h.inFunded = true
    try {
      return await fn()
    } finally {
      h.inFunded = false
    }
  },
}))
vi.mock('@controller/lib/showcase-builder/design', () => ({ recipeOf: () => null, refitDesign: h.refit }))
vi.mock('@controller/lib/showcase-builder/pick', () => ({ firstDesign: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({
  outreachPool: () => ({
    query: async (_sql: string, p: any[]) => {
      if (h.countFails) throw new Error('db')
      if (h.made >= p[1]) return { rows: [] }
      h.made++
      return { rows: [{ id: p[0] }] }
    },
  }),
}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({
    query: async (sql: string, p: any[]) => {
      if (sql.startsWith('SELECT')) return { rows: [{ pictures: h.stored }] }
      if (sql.includes('"pictures": []')) {
        if ((h.stored ?? []).every(x => x.sketch)) h.stored = []
        return { rows: [] }
      }
      if (JSON.stringify(h.stored) !== (p[2] ?? 'null')) return { rows: [] }
      h.stored = JSON.parse(p[1])
      h.going = p[3]
      h.saves.push(h.stored!)
      return { rows: [{ id: p[0] }] }
    },
  }),
}))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: async (id: string) => ({ id, ownerId: 'o-1' }), updateShowcase: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ syncShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: vi.fn(async () => null) }))

import { AI_FEATURE, AI_LIMIT_MS, AI_PICTURE_CAP, dropSketchPhotos, findPhotos, searchPictures, startPictures, STOCK_LIMIT_MS } from '@controller/lib/outreach/build/sketch-content'

const PLAN = [['a'], ['b'], ['c'], ['d']]
const CTX = { contactId: 'c-1', kind: 'bakery', city: 'Pune' }
const stockPic = (n: string) => ({ url: `https://s/${n}.jpg`, width: 1, height: 1, credit: { name: 'P', source: 'pexels' }, alt: n })
const ai = (n: string) => ({ url: `https://ai/${n}.jpg`, width: 1, height: 1, credit: null, source: 'ai' })
const later = () => {
  let done!: (v: any) => void
  const p = new Promise<any>(r => (done = r))
  return { p, done }
}
/** A place's own search has one query, the fallback the other places' three. */
const own = (r: any) => (r.queries.length === 1 ? r.queries[0] : null)
const images = () => (h.stored ?? []).map(p => p.image)

beforeEach(() => {
  h.stock.mockReset().mockResolvedValue(null)
  h.pictureFor.mockReset().mockResolvedValue(null)
  h.funded.length = 0
  h.inFunded = false
  h.left = 10
  h.refit.mockClear()
  h.saves.length = 0
  h.made = 0
  h.countFails = false
  h.stored = null
  h.going = false
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('searchPictures', () => {
  it('looks two at a time, hands each turn on, shows each picture as it lands and keeps it in its place', async () => {
    const waits: Record<string, ReturnType<typeof later>> = { a: later(), b: later(), c: later(), d: later() }
    h.stock.mockImplementation((r: any) => waits[own(r)!].p)
    const s = searchPictures('site-1', PLAN, CTX)
    const asked = () => h.stock.mock.calls.map(c => own(c[0]))
    expect(asked()).toEqual(['a', 'b'])
    waits.b.done(stockPic('b'))
    await vi.waitFor(() => expect(h.saves).toHaveLength(1))
    // Past an empty first place it names its own, so it does not jump when that one is filled.
    expect(h.stored).toEqual([{ image: 'https://s/b.jpg', alt: 'b', credit: { name: 'P', source: 'pexels' }, sketch: true, at: 1 }])
    expect(h.going).toBe(true)
    await vi.waitFor(() => expect(asked()).toEqual(['a', 'b', 'c']))
    waits.a.done(stockPic('a'))
    await vi.waitFor(() => expect(h.saves).toHaveLength(2))
    expect(h.stored!.map(p => [p.image, p.at])).toEqual([['https://s/a.jpg', undefined], ['https://s/b.jpg', undefined]])
    await vi.waitFor(() => expect(asked()).toEqual(['a', 'b', 'c', 'd']))
    waits.d.done(stockPic('d'))
    waits.c.done(stockPic('c'))
    await s.done
    expect(images()).toEqual(['https://s/a.jpg', 'https://s/b.jpg', 'https://s/c.jpg', 'https://s/d.jpg'])
    // Marked as the sketch's, so the full build replaces them with pictures from the art direction.
    expect(h.stored!.every(p => p.sketch === true && !('at' in p))).toBe(true)
    expect(h.going).toBe(false)
    expect(s.empty()).toBe(0)
    expect(h.pictureFor).not.toHaveBeenCalled()
  })

  it('runs two stock searches at a time for a site, every place looking in its own words and then in the others\'', async () => {
    let now = 0
    let most = 0
    h.stock.mockImplementation(async () => {
      most = Math.max(most, ++now)
      await new Promise(r => setTimeout(r, 1))
      now--
      return null
    })
    await searchPictures('site-1', PLAN, CTX).done
    expect([most, h.stock.mock.calls.length]).toEqual([2, 8])
  })

  it('makes the first three places stock left empty side by side, in one run on the site budget', async () => {
    const waits: Record<number, ReturnType<typeof later>> = { 1344: later(), 768: later(), 1024: later() }
    const allowed: boolean[] = []
    h.pictureFor.mockImplementation((r: any) => (allowed.push(r.aiAllowed()), waits[r.ai.width].p))
    const s = searchPictures('site-1', PLAN, CTX)
    // All three are under way before the first is ready.
    await vi.waitFor(() => expect(h.pictureFor).toHaveBeenCalledTimes(AI_PICTURE_CAP))
    expect(h.funded).toEqual([{ site: 'site-1' }])
    expect(allowed).toEqual([true, true, true])
    const first = h.pictureFor.mock.calls.map(c => c[0]).find(r => r.ai.width === 1344)
    expect(first.stock).toBeNull()
    // The opening's picture at standard quality, the others at draft.
    expect(first.ai).toMatchObject({ feature: AI_FEATURE, quality: 'standard', skipGallery: true, width: 1344, height: 768 })
    expect(h.pictureFor.mock.calls.map(c => c[0]).filter(r => r.ai.width !== 1344).map(r => r.ai.quality)).toEqual(['draft', 'draft'])
    expect(first.ai.prompt).toMatch(/bakery in Pune, India/)
    expect(first.ai.prompt).toMatch(/No people's faces, no text, no logos/)
    waits[1024].done(ai('c'))
    // Described by what it shows, never as the business itself.
    await vi.waitFor(() => expect(h.stored).toEqual([{ image: 'https://ai/c.jpg', alt: 'The finished result', ai: true, sketch: true, at: 2 }]))
    waits[1344].done(ai('a'))
    waits[768].done(ai('b'))
    await s.done
    expect(h.stored).toEqual(['a', 'b', 'c'].map(n => expect.objectContaining({ image: `https://ai/${n}.jpg`, ai: true, sketch: true })))
    expect(h.stored!.every(p => p.alt && !/bakery|Pune/i.test(p.alt))).toBe(true)
    expect(h.made).toBe(3)
  })

  it('one that fails or takes too long stops no other, and its place gets a stock photo from another search', async () => {
    vi.useFakeTimers()
    h.stock.mockImplementation(async (r: any) => (own(r) ? null : stockPic(`any-${r.shape}`)))
    h.pictureFor.mockImplementation((r: any) => (r.ai.width === 1344 ? new Promise(() => {}) : r.ai.width === 768 ? Promise.reject(new Error('gpu down')) : Promise.resolve(ai('c'))))
    const s = searchPictures('site-1', PLAN, CTX)
    await vi.advanceTimersByTimeAsync(AI_LIMIT_MS - 1)
    expect(images()).toEqual(['https://s/any-story.jpg', 'https://ai/c.jpg', 'https://s/any-landscape.jpg'])
    await vi.advanceTimersByTimeAsync(1)
    await s.done
    expect(images()).toEqual(['https://s/any-hero.jpg', 'https://s/any-story.jpg', 'https://ai/c.jpg', 'https://s/any-landscape.jpg'])
  })

  it('waits for a stock search no longer than its limit, and still takes its photo while the place is empty', async () => {
    vi.useFakeTimers()
    const slow = later()
    const made = later()
    h.stock.mockImplementation((r: any) => (own(r) === 'a' ? slow.p : Promise.resolve(stockPic(r.queries[0]))))
    h.pictureFor.mockReturnValue(made.p)
    const s = searchPictures('site-1', PLAN, CTX)
    let ended = false
    void s.stock.then(() => (ended = true))
    await vi.advanceTimersByTimeAsync(STOCK_LIMIT_MS - 1)
    expect(ended).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect([ended, s.empty(), h.pictureFor.mock.calls.length]).toEqual([true, 1, 1])
    slow.done(stockPic('a'))
    await vi.advanceTimersByTimeAsync(0)
    expect(images()[0]).toBe('https://s/a.jpg')
    made.done(ai('a'))
    await s.done
    expect(images()[0]).toBe('https://s/a.jpg')
  })

  it('puts one made after its limit in its place, and names no place once the search has ended', async () => {
    vi.useFakeTimers()
    const waits: Record<number, ReturnType<typeof later>> = { 1344: later(), 768: later() }
    h.stock.mockImplementation(async (r: any) => (r.shape === 'landscape' ? stockPic(r.queries[0]) : null))
    h.pictureFor.mockImplementation((r: any) => waits[r.ai.width].p)
    const s = searchPictures('site-1', PLAN, CTX)
    await vi.advanceTimersByTimeAsync(AI_LIMIT_MS)
    await s.done
    const places = () => h.stored!.map(p => [p.image, p.at])
    expect(places()).toEqual([['https://s/c.jpg', undefined], ['https://s/d.jpg', undefined]])
    expect(h.going).toBe(false)
    waits[768].done(ai('b'))
    await vi.advanceTimersByTimeAsync(0)
    expect(places()).toEqual([['https://ai/b.jpg', undefined], ['https://s/c.jpg', undefined], ['https://s/d.jpg', undefined]])
    waits[1344].done(ai('a'))
    await vi.advanceTimersByTimeAsync(0)
    expect(images()).toEqual(['https://ai/a.jpg', 'https://ai/b.jpg', 'https://s/c.jpg', 'https://s/d.jpg'])
    expect(h.going).toBe(false)
  })

  it('counts each picture before making it: none past the cap, none when it cannot be counted', async () => {
    h.pictureFor.mockResolvedValue(ai('x'))
    h.made = AI_PICTURE_CAP - 1
    await searchPictures('site-1', PLAN, CTX).done
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
    h.stored = null
    await searchPictures('site-1', PLAN, CTX).done
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
    h.made = 0
    h.countFails = true
    await searchPictures('site-1', PLAN, CTX).done
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
  })

  it('saves nothing more once a design or the owner has put pictures there', async () => {
    const late = later()
    h.stock.mockImplementation((r: any) => (own(r) === 'a' ? Promise.resolve(stockPic('a')) : own(r) === 'b' ? late.p : Promise.resolve(null)))
    const s = searchPictures('site-1', PLAN, CTX)
    await vi.waitFor(() => expect(h.saves).toHaveLength(1))
    h.stored = [{ image: 'https://owner/1.jpg' }]
    late.done(stockPic('b'))
    await s.done
    expect(images()).toEqual(['https://owner/1.jpg'])
    expect(h.saves).toHaveLength(1)
  })
})

describe('dropSketchPhotos', () => {
  it('leaves an empty list, so a search still under way for the old trade saves nothing', async () => {
    const late = later()
    h.stock.mockImplementation((r: any) => (own(r) === 'b' ? late.p : Promise.resolve(null)))
    const s = searchPictures('site-1', PLAN, CTX)
    await dropSketchPhotos('site-1')
    expect(h.stored).toEqual([])
    late.done(stockPic('b'))
    await s.done
    expect(h.stored).toEqual([])
  })

  it('stops the search under way here: one begun after an earlier correction finds the same empty list', async () => {
    const late = later()
    h.stock.mockReturnValue(late.p)
    h.stored = []
    const s = startPictures(site('s-9'), {}, LEAD)!
    await dropSketchPhotos('s-9')
    late.done(stockPic('bread'))
    await s.done
    expect(h.saves).toEqual([])
    expect(h.stored).toEqual([])
  })

  it("keeps a design's or the owner's pictures", async () => {
    h.stored = [{ image: 'https://owner/1.jpg' }]
    await dropSketchPhotos('site-1')
    expect(images()).toEqual(['https://owner/1.jpg'])
  })
})

const site = (id: string, content: Record<string, unknown> = {}) => ({ id, content, business: { city: 'Pune' } }) as any
const LEAD = { id: 'c-1', category: 'Bakery', city: 'Pune' }

describe('startPictures', () => {
  it('gives the search under way, and looks for the same thing twice at most, a minute apart', async () => {
    vi.useFakeTimers()
    const first = startPictures(site('s-1'), {}, LEAD)!
    expect(startPictures(site('s-1'), {}, LEAD)).toBe(first)
    await first.done
    expect(startPictures(site('s-1'), {}, LEAD)).toBeNull()
    await vi.advanceTimersByTimeAsync(60_000)
    const second = startPictures(site('s-1'), {}, LEAD)!
    expect(second).toBeTruthy()
    await second.done
    await vi.advanceTimersByTimeAsync(60_000)
    expect(startPictures(site('s-1'), {}, LEAD)).toBeNull()
    // Another trade is another search, and the Find pictures step may always look again.
    const other = startPictures(site('s-1'), {}, { ...LEAD, category: 'Mobile shop' })!
    expect(other).toBeTruthy()
    await other.done
    const again = startPictures(site('s-1'), {}, { ...LEAD, category: 'Mobile shop' }, true)!
    expect(again).toBeTruthy()
    await again.done
  })

  it('finishes a list a restart left half full: only its empty places, never a photo it has', async () => {
    const photo = 'https://cdn/x/stock/pexels-11.webp'
    h.stored = [{ image: 'https://s/b.jpg', sketch: true, at: 1 }, { image: photo, sketch: true, at: 3 }]
    h.stock.mockImplementation(async (r: any) => stockPic(r.shape))
    const left = (secondsAgo: number) => site('s-4', { pictures: h.stored, picturesAt: new Date(Date.now() - secondsAgo * 1000).toISOString() })
    // Still being filled, maybe by the other pod.
    expect(startPictures(left(30), {}, LEAD)).toBeNull()
    await startPictures(left(61), {}, LEAD)!.done
    expect(h.stock.mock.calls.map(c => c[0].shape)).toEqual(['hero', 'landscape'])
    expect([...h.stock.mock.calls[0][0].used]).toEqual(['pexels:11'])
    expect(images()).toEqual(['https://s/hero.jpg', 'https://s/b.jpg', 'https://s/landscape.jpg', photo])
    expect([h.stored!.some(p => 'at' in p), h.going]).toEqual([false, false])
    // The owner's pictures are never a half-filled list.
    expect(startPictures(site('s-5', { pictures: [{ image: 'https://owner/1.jpg' }], picturesAt: '2026-11-24T10:00:00.000Z' }), {}, LEAD)).toBeNull()
  })

  it('with nothing left of the site budget the empty places still look for stock photos, and none is made or counted', async () => {
    h.left = 0
    await searchPictures('site-1', PLAN, CTX).done
    expect(h.funded).toEqual([])
    expect(h.pictureFor).not.toHaveBeenCalled()
    expect(h.made).toBe(0)
    expect(h.stock.mock.calls.filter(c => !own(c[0]))).toHaveLength(4)
  })

  it('draws the worn design again for the pictures: once the stock ones are in, and at the end', async () => {
    h.stock.mockImplementation(async (r: any) => stockPic(r.shape))
    await startPictures(site('s-6'), {}, LEAD)!.done
    await vi.waitFor(() => expect(h.refit).toHaveBeenCalledTimes(2))
    expect(h.refit.mock.calls.map(c => c[0].id)).toEqual(['s-6', 's-6'])
  })

  it('starts none for a site that has pictures, or a business nobody has described', () => {
    expect(startPictures(site('s-2', { pictures: [{ image: 'https://owner/1.jpg' }] }), {}, LEAD)).toBeNull()
    expect(startPictures(site('s-2'), {}, { id: 'c-1', category: null, city: null })).toBeNull()
    expect(h.stock).not.toHaveBeenCalled()
  })
})

describe('findPhotos', () => {
  it('waits for the stock photos only and says how many pictures are still coming', async () => {
    const made = later()
    h.stock.mockImplementation(async (r: any) => (r.shape === 'hero' ? null : stockPic(r.queries[0])))
    h.pictureFor.mockReturnValue(made.p)
    expect(await findPhotos(site('s-3'), {}, LEAD)).toEqual({ searched: true, coming: 1 })
    expect(h.stored).toHaveLength(3)
    made.done(ai('hero'))
    await vi.waitFor(() => expect(images()[0]).toBe('https://ai/hero.jpg'))
    expect(await findPhotos(site('s-3', { pictures: h.stored! }), {}, LEAD)).toEqual({ searched: false, coming: 0 })
  })
})
