import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ CampaignError: class CampaignError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({
  RuleError: class RuleError extends Error {},
  listSegments: vi.fn(), fieldCatalog: vi.fn(), saveSegment: vi.fn(), getSegment: vi.fn(), deleteSegment: vi.fn(), audienceStats: vi.fn(), cleanRules: vi.fn((r: unknown) => r),
}))
vi.mock('@controller/lib/ecom-campaigns/suppression', () => ({ SUPPRESSION_REASONS: ['unsubscribed', 'bounced', 'complaint', 'manual'], addSuppression: vi.fn(), listSuppressions: vi.fn(), removeSuppression: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/campaigns/segments/route'
import { GET as GET_ONE, PATCH, DELETE } from '@controller/app/api/(controller)/controller/marketing/campaigns/segments/[id]/route'
import { GET as PREVIEW } from '@controller/app/api/(controller)/controller/marketing/campaigns/segments/preview/route'
import { GET as SUP_GET, POST as SUP_POST, DELETE as SUP_DELETE } from '@controller/app/api/(controller)/controller/marketing/campaigns/suppressions/route'
import { requireController } from '@/lib/controller-auth/gate'
import { audienceStats, cleanRules, deleteSegment, fieldCatalog, getSegment, listSegments, saveSegment } from '@controller/lib/ecom-campaigns/segments'
import { addSuppression, listSuppressions, removeSuppression } from '@controller/lib/ecom-campaigns/suppression'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = { params: Promise.resolve({ id: ID }) }
const req = (path = '', method = 'GET', body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/campaigns/${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const deny = () => vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('segments', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET(req('segments'))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listSegments).not.toHaveBeenCalled()
  })

  it('GET returns segments and the field catalog for the scoped datasets', async () => {
    vi.mocked(listSegments).mockResolvedValue([{ id: ID }] as any)
    vi.mocked(fieldCatalog).mockResolvedValue({ tags: [] } as any)
    expect(await (await GET(req('segments?datasets=a,b'))).json()).toEqual({ segments: [{ id: ID }], catalog: { tags: [] } })
    expect(fieldCatalog).toHaveBeenCalledWith(['a', 'b'])
  })

  it('POST is gated on marketing:write', async () => {
    deny()
    expect((await POST(req('segments', 'POST', { name: 'n' }))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(saveSegment).not.toHaveBeenCalled()
  })

  it('POST 400s without a name', async () => {
    expect((await POST(req('segments', 'POST', { name: '  ' }))).status).toBe(400)
  })

  it('POST creates a segment', async () => {
    vi.mocked(saveSegment).mockResolvedValue({ id: ID } as any)
    const res = await POST(req('segments', 'POST', { name: 'VIPs', dataset_ids: ['d1', 5], rules: { all: [] } }))
    expect(res.status).toBe(201)
    expect(saveSegment).toHaveBeenCalledWith(null, { name: 'VIPs', description: null, dataset_ids: ['d1'], rules: { all: [] } }, 'a1')
  })
})

describe('segments/[id]', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET_ONE(req(`segments/${ID}`), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(getSegment).not.toHaveBeenCalled()
  })

  it('GET returns the segment with stats; 404 when missing', async () => {
    vi.mocked(getSegment).mockResolvedValueOnce({ id: ID, dataset_ids: ['d1'], rules: {} } as any).mockResolvedValueOnce(null as any)
    vi.mocked(audienceStats).mockResolvedValue({ total: 4 } as any)
    expect((await (await GET_ONE(req(`segments/${ID}`), ctx)).json()).stats).toEqual({ total: 4 })
    expect((await GET_ONE(req(`segments/${ID}`), ctx)).status).toBe(404)
  })

  it('PATCH is gated on marketing:write', async () => {
    deny()
    expect((await PATCH(req(`segments/${ID}`, 'PATCH', {}), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(saveSegment).not.toHaveBeenCalled()
  })

  it('PATCH keeps previous values for omitted fields', async () => {
    vi.mocked(getSegment).mockResolvedValue({ id: ID, name: 'Old', description: 'd', dataset_ids: ['d1'], rules: { r: 1 } } as any)
    vi.mocked(saveSegment).mockResolvedValue({ id: ID } as any)
    await PATCH(req(`segments/${ID}`, 'PATCH', { name: 'New' }), ctx)
    expect(saveSegment).toHaveBeenCalledWith(ID, { name: 'New', description: 'd', dataset_ids: ['d1'], rules: { r: 1 } }, 'a1')
  })

  it('PATCH maps a RuleError to 400', async () => {
    const { RuleError } = await import('@controller/lib/ecom-campaigns/segments')
    vi.mocked(getSegment).mockResolvedValue({ id: ID, name: 'Old', dataset_ids: [], rules: {} } as any)
    vi.mocked(saveSegment).mockRejectedValue(new RuleError('bad rule'))
    const res = await PATCH(req(`segments/${ID}`, 'PATCH', {}), ctx)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad rule' })
  })

  it('DELETE is gated on marketing:write', async () => {
    deny()
    expect((await DELETE(req(`segments/${ID}`, 'DELETE'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(deleteSegment).not.toHaveBeenCalled()
  })

  it('DELETE removes, or 404s', async () => {
    vi.mocked(deleteSegment).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await (await DELETE(req(`segments/${ID}`, 'DELETE'), ctx)).json()).toEqual({ ok: true })
    expect((await DELETE(req(`segments/${ID}`, 'DELETE'), ctx)).status).toBe(404)
  })
})

describe('segments/preview', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await PREVIEW(req('segments/preview'))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(audienceStats).not.toHaveBeenCalled()
  })

  it('counts the audience for the given datasets and rules', async () => {
    vi.mocked(audienceStats).mockResolvedValue({ total: 2 } as any)
    const rules = encodeURIComponent(JSON.stringify({ all: [] }))
    expect(await (await PREVIEW(req(`segments/preview?datasets=a,b&rules=${rules}`))).json()).toEqual({ stats: { total: 2 } })
    expect(cleanRules).toHaveBeenCalledWith({ all: [] })
    expect(audienceStats).toHaveBeenCalledWith(['a', 'b'], { all: [] })
  })

  it('400s on rules that are not JSON', async () => {
    const res = await PREVIEW(req('segments/preview?rules=%7Bnope'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'The rules are not valid JSON' })
  })
})

describe('suppressions', () => {
  it('every method is gated (read for GET, write otherwise)', async () => {
    deny()
    expect((await SUP_GET(req('suppressions'))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    expect((await SUP_POST(req('suppressions', 'POST', { values: 'a@b.c' }))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect((await SUP_DELETE(req(`suppressions?id=${ID}`, 'DELETE'))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect(listSuppressions).not.toHaveBeenCalled()
    expect(addSuppression).not.toHaveBeenCalled()
    expect(removeSuppression).not.toHaveBeenCalled()
  })

  it('GET lists with paging', async () => {
    vi.mocked(listSuppressions).mockResolvedValue({ rows: [], total: 0 } as any)
    expect(await (await SUP_GET(req('suppressions?limit=5&q=x'))).json()).toEqual({ rows: [], total: 0 })
    expect(listSuppressions).toHaveBeenCalledWith({ limit: 5, offset: 0, q: 'x' })
  })

  it('POST adds valid values and reports the invalid ones', async () => {
    vi.mocked(addSuppression).mockImplementation(async v => (v === 'junk' ? null : ({ id: v } as any)))
    const res = await SUP_POST(req('suppressions', 'POST', { values: 'a@b.c\njunk, +919800000000', reason: 'bounced' }))
    expect(await res.json()).toEqual({ added: 2, invalid: ['junk'] })
    expect(addSuppression).toHaveBeenCalledWith('a@b.c', 'bounced', 'controller', 'a1')
  })

  it('POST files an unknown reason as manual', async () => {
    vi.mocked(addSuppression).mockResolvedValue({ id: 'x' } as any)
    await SUP_POST(req('suppressions', 'POST', { values: 'a@b.c', reason: 'nope' }))
    expect(addSuppression).toHaveBeenCalledWith('a@b.c', 'manual', 'controller', 'a1')
  })

  it('POST 400s with nothing to add', async () => {
    expect((await SUP_POST(req('suppressions', 'POST', { values: ' ' }))).status).toBe(400)
  })

  it('DELETE removes, or 404s on a bad id', async () => {
    vi.mocked(removeSuppression).mockResolvedValue(true)
    expect(await (await SUP_DELETE(req(`suppressions?id=${ID}`, 'DELETE'))).json()).toEqual({ ok: true })
    expect((await SUP_DELETE(req('suppressions?id=x', 'DELETE'))).status).toBe(404)
  })
})
