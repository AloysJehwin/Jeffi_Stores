// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Starter lists beside a Showcase's design: services and questions where the site has none; mood pictures only where
// it has no pictures of its own, and with `keepPictures` (an outreach sketch's words pass) never over the sketch's.

const m = vi.hoisted(() => ({ query: vi.fn(), starter: vi.fn(), pictures: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@/lib/site/studio', () => ({ showcaseStarter: m.starter, showcasePictures: m.pictures, StudioAiDownError: class extends Error {} }))
vi.mock('@/lib/showcase/starter', () => ({ bareServices: () => false, starterFill: () => ({ faqs: [{ question: 'Q', answer: 'A' }] }) }))
vi.mock('@/lib/showcase/views', () => ({ workViews: () => [] }))

import { addStarterContent } from '@controller/lib/showcase-builder/starter'

const SKETCHED = { image: 'https://images.example.com/a.jpg', sketch: true }
const site = (content: Record<string, unknown>) => ({ id: 'site-1', business: { name: 'Lens & Light' }, content }) as never

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [] })
  m.starter.mockResolvedValue({ services: [], faqs: [] })
  m.pictures.mockResolvedValue({ pictures: [{ image: 'https://images.example.com/mood.jpg', ai: true }] })
})

describe('addStarterContent', () => {
  it('replaces a sketch’s pictures with mood pictures for a design of its own', async () => {
    await addStarterContent(site({ pictures: [SKETCHED] }), {} as never)
    expect(m.pictures).toHaveBeenCalled()
    expect(m.query.mock.calls[0][0]).toContain("e->>'sketch' IS DISTINCT FROM 'true'")
  })

  it('keeps the sketch’s pictures with keepPictures, and adds them only to a site with none, never over any that landed', async () => {
    await addStarterContent(site({ pictures: [SKETCHED] }), {} as never, { keepPictures: true })
    expect(m.pictures).not.toHaveBeenCalled()
    await addStarterContent(site({}), {} as never, { keepPictures: true })
    expect(m.pictures).toHaveBeenCalledTimes(1)
    const sql = m.query.mock.calls.at(-1)![0] as string
    expect(sql).toContain("jsonb_array_length(content->'pictures')")
    expect(sql).not.toContain("e->>'sketch'")
  })
})
