// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The sketch's picture fill: stock first, then (for a slot stock left empty) a draft mood picture made by the platform,
// at most 3 per site ever, none after the first error, saved only over what this run wrote.

const h = vi.hoisted(() => ({
  stock: vi.fn(),
  pictureFor: vi.fn(),
  funded: [] as { label: string; budget: number }[],
  extra: { sketchAi: null as any },
  sites: [] as { sql: string; p: any[] }[],
  outreachSql: [] as string[],
  readFails: false,
}))
vi.mock('@/lib/ai/stock', () => ({ seedOf: () => 7, stockPicture: h.stock, pictureFor: h.pictureFor }))
vi.mock('@/lib/ai/billing', () => ({
  platformFunding: () => ({ remainingInr: 10, spentInr: 0 }),
  runPlatformFunded: (label: string, budget: number, fn: () => unknown) => (h.funded.push({ label, budget }), fn()),
}))
vi.mock('@controller/lib/outreach/db', () => ({
  outreachPool: () => ({
    query: async (sql: string, p: any[]) => {
      h.outreachSql.push(sql.replace(/\s+/g, ' ').trim())
      if (sql.startsWith('SELECT')) {
        if (h.readFails) throw new Error('db')
        return { rows: [{ s: h.extra.sketchAi }] }
      }
      h.extra.sketchAi = JSON.parse(p[1])
      return { rows: [] }
    },
  }),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async (sql: string, p: any[]) => (h.sites.push({ sql, p }), { rows: [] }) }) }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn(), updateShowcase: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ syncShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/site-studio/themes', () => ({ applyTheme: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ buildRunning: () => false, getStudioSession: vi.fn() }))

import { AI_FEATURE, AI_PICTURE_CAP, fetchPhotos } from '@controller/lib/outreach/build/sketch-content'

const PLAN = [['a'], ['b'], ['c'], ['d']]
const CTX = { contactId: 'c-1', kind: 'bakery', city: 'Pune' }
const stockPic = (n: string) => ({ url: `https://s/${n}.jpg`, width: 1, height: 1, credit: { name: 'P', source: 'pexels' }, alt: n })
const ai = (n: string) => ({ url: `https://ai/${n}.jpg`, width: 1, height: 1, credit: null, source: 'ai' })
const saved = () => h.sites.map(s => JSON.parse(s.p[1]))

describe('fetchPhotos', () => {
  beforeEach(() => {
    h.stock.mockReset().mockResolvedValue(null)
    h.pictureFor.mockReset()
    h.funded.length = 0
    h.sites.length = 0
    h.outreachSql.length = 0
    h.extra.sketchAi = null
    h.readFails = false
  })

  it('makes no AI picture when stock fills every slot', async () => {
    h.stock.mockImplementation(async (r: any) => stockPic(r.queries[0]))
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).not.toHaveBeenCalled()
    expect(saved()).toHaveLength(1)
    expect(saved()[0]).toHaveLength(4)
    // Marked as the sketch's, so the full build replaces them with pictures from the art direction.
    expect(saved()[0].every((p: any) => p.sketch === true)).toBe(true)
  })

  it('makes up to 3 platform-funded draft pictures for empty slots, saved as ai without a credit, never twice', async () => {
    h.pictureFor.mockImplementation(async (r: any) => ai(`${r.ai.width}x${r.ai.height}`))
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.funded).toEqual([{ label: 'outreach', budget: expect.any(Number) }])
    expect(h.pictureFor).toHaveBeenCalledTimes(AI_PICTURE_CAP)
    const first = h.pictureFor.mock.calls[0][0]
    expect(first.stock).toBeNull()
    expect(first.ai).toMatchObject({ feature: AI_FEATURE, quality: 'draft', skipGallery: true, width: 1344, height: 768 })
    expect(first.ai.prompt).toMatch(/bakery in Pune, India/)
    expect(first.ai.prompt).toMatch(/No people's faces, no text, no logos/)
    expect(saved()).toEqual([[{ image: 'https://ai/1344x768.jpg', ai: true, sketch: true }, { image: 'https://ai/768x1024.jpg', ai: true, sketch: true }, { image: 'https://ai/1024x768.jpg', ai: true, sketch: true }]])
    expect(h.extra.sketchAi).toEqual({ n: 3, failed: false })
    // A retry or restart generates nothing more.
    h.pictureFor.mockClear()
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).not.toHaveBeenCalled()
  })

  it('fills only the gaps, keeps the stock pictures in slot order and saves over the stock list only', async () => {
    h.stock.mockImplementation(async (r: any) => (r.shape === 'story' ? stockPic('story') : null))
    h.pictureFor.mockImplementation(async () => ai('x'))
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).toHaveBeenCalledTimes(2)
    expect(saved()[0]).toHaveLength(1)
    expect(saved()[1].map((p: any) => !!p.ai)).toEqual([true, false, true])
    expect(h.sites[1].sql).toContain("content->'pictures' = $3::jsonb")
    expect(JSON.parse(h.sites[1].p[2])).toEqual(saved()[0])
  })

  it('counts earlier pictures against the cap and makes no more once it is reached', async () => {
    h.extra.sketchAi = { n: 2, failed: false }
    h.pictureFor.mockImplementation(async () => ai('x'))
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
    expect(h.extra.sketchAi).toEqual({ n: 3, failed: false })
  })

  it('stops after the first error and never tries again', async () => {
    h.pictureFor.mockRejectedValueOnce(new Error('gpu down'))
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
    expect(h.extra.sketchAi).toMatchObject({ failed: true })
    expect(h.sites).toHaveLength(0)
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).toHaveBeenCalledTimes(1)
  })

  it('makes none when the saved count cannot be read', async () => {
    h.readFails = true
    await fetchPhotos('site-1', PLAN, CTX)
    expect(h.pictureFor).not.toHaveBeenCalled()
  })
})
