import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/outreach/list-sync', () => ({ sheetConnection: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ CampaignError: class CampaignError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/ecom-campaigns/sources', () => ({ outreachLists: vi.fn(), PLATFORM_LABELS: { customers: 'Customers' } }))
vi.mock('@controller/lib/ecom-campaigns/datasets', () => ({
  listDatasets: vi.fn(), createDataset: vi.fn(), previewOrigin: vi.fn(), getDataset: vi.fn(), listContacts: vi.fn(),
  updateDataset: vi.fn(), remapDataset: vi.fn(), deleteDataset: vi.fn(), syncDataset: vi.fn(), saveRow: vi.fn(), deleteRow: vi.fn(),
}))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/campaigns/datasets/route'
import { POST as PREVIEW } from '@controller/app/api/(controller)/controller/marketing/campaigns/datasets/preview/route'
import { GET as GET_ONE, PATCH, DELETE } from '@controller/app/api/(controller)/controller/marketing/campaigns/datasets/[id]/route'
import { POST as SYNC } from '@controller/app/api/(controller)/controller/marketing/campaigns/datasets/[id]/sync/route'
import { POST as ROW_POST, PATCH as ROW_PATCH, DELETE as ROW_DELETE } from '@controller/app/api/(controller)/controller/marketing/campaigns/datasets/[id]/rows/route'
import { requireController } from '@/lib/controller-auth/gate'
import { createDataset, deleteDataset, deleteRow, getDataset, listContacts, listDatasets, previewOrigin, remapDataset, saveRow, syncDataset, updateDataset } from '@controller/lib/ecom-campaigns/datasets'
import { outreachLists } from '@controller/lib/ecom-campaigns/sources'
import { sheetConnection } from '@controller/lib/outreach/list-sync'

const ID = '11111111-1111-4111-8111-111111111111'
const ROW = '22222222-2222-4222-8222-222222222222'
const ctx = { params: Promise.resolve({ id: ID }) }
const req = (path = '', method = 'GET', body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/campaigns/datasets${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const deny = () => vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))
const manual = { source: 'manual', name: 'Leads' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('datasets', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET(req())).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listDatasets).not.toHaveBeenCalled()
  })

  it('GET returns datasets, platform sources and the sheet connection', async () => {
    vi.mocked(listDatasets).mockResolvedValue([{ id: ID }] as any)
    vi.mocked(outreachLists).mockResolvedValue([{ id: 'l1' }] as any)
    vi.mocked(sheetConnection).mockResolvedValue({ connected: true } as any)
    expect(await (await GET(req())).json()).toEqual({ datasets: [{ id: ID }], platform: { kinds: { customers: 'Customers' }, lists: [{ id: 'l1' }] }, sheet: { connected: true } })
  })

  it('GET falls back when the optional sources fail', async () => {
    vi.mocked(listDatasets).mockResolvedValue([] as any)
    vi.mocked(outreachLists).mockRejectedValue(new Error('x'))
    vi.mocked(sheetConnection).mockRejectedValue(new Error('x'))
    const j = await (await GET(req())).json()
    expect(j.platform.lists).toEqual([])
    expect(j.sheet.connected).toBe(false)
  })

  it('POST is gated on marketing:write', async () => {
    deny()
    expect((await POST(req('', 'POST', manual))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(createDataset).not.toHaveBeenCalled()
  })

  it('POST 400s without a name', async () => {
    expect((await POST(req('', 'POST', { source: 'manual' }))).status).toBe(400)
    expect(createDataset).not.toHaveBeenCalled()
  })

  it('POST 400s on an unknown source (ImportError)', async () => {
    const res = await POST(req('', 'POST', { source: 'ftp', name: 'x' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Unknown source.' })
  })

  it('POST creates a dataset and caps the error list', async () => {
    vi.mocked(createDataset).mockResolvedValue({ dataset: { id: ID }, sync: {}, errors: Array.from({ length: 60 }, (_, i) => `e${i}`) } as any)
    const res = await POST(req('', 'POST', manual))
    expect(res.status).toBe(201)
    const j = await res.json()
    expect(j.dataset).toEqual({ id: ID })
    expect(j.errors).toHaveLength(50)
    expect(createDataset).toHaveBeenCalledWith(expect.objectContaining({ name: 'Leads', actor: 'a1', defaultConsent: 'unknown' }))
  })
})

describe('datasets/preview', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await PREVIEW(req('/preview', 'POST', manual))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(previewOrigin).not.toHaveBeenCalled()
  })

  it('returns the preview', async () => {
    vi.mocked(previewOrigin).mockResolvedValue({ total: 3 } as any)
    expect(await (await PREVIEW(req('/preview', 'POST', manual))).json()).toEqual({ preview: { total: 3 } })
  })

  it('400s when the sheet link is missing', async () => {
    expect((await PREVIEW(req('/preview', 'POST', { source: 'google_sheet' }))).status).toBe(400)
  })
})

describe('datasets/[id]', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET_ONE(req(`/${ID}`), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(getDataset).not.toHaveBeenCalled()
  })

  it('GET returns the dataset with its contacts; 404 for a bad id or a missing dataset', async () => {
    vi.mocked(getDataset).mockResolvedValueOnce({ id: ID } as any).mockResolvedValueOnce(null as any)
    vi.mocked(listContacts).mockResolvedValue({ rows: [], total: 0 } as any)
    expect(await (await GET_ONE(req(`/${ID}`), ctx)).json()).toEqual({ dataset: { id: ID }, contacts: { rows: [], total: 0 } })
    expect((await GET_ONE(req(`/${ID}`), ctx)).status).toBe(404)
    expect((await GET_ONE(req('/x'), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
  })

  it('PATCH is gated on marketing:write', async () => {
    deny()
    expect((await PATCH(req(`/${ID}`, 'PATCH', {}), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(updateDataset).not.toHaveBeenCalled()
  })

  it('PATCH updates, and remaps when a mapping is sent', async () => {
    vi.mocked(updateDataset).mockResolvedValue({ id: ID } as any)
    vi.mocked(getDataset).mockResolvedValue({ id: ID, mapped: true } as any)
    vi.mocked(remapDataset).mockResolvedValue({ updated: 2 } as any)
    expect(await (await PATCH(req(`/${ID}`, 'PATCH', { name: ' New ', auto_sync: true }), ctx)).json()).toEqual({ dataset: { id: ID } })
    expect(updateDataset).toHaveBeenCalledWith(ID, { name: 'New', default_consent: undefined, auto_sync: true })
    expect(await (await PATCH(req(`/${ID}`, 'PATCH', { mapping: { email: 'Mail' } }), ctx)).json()).toEqual({ dataset: { id: ID, mapped: true }, sync: { updated: 2 } })
    expect(remapDataset).toHaveBeenCalledWith(ID, { email: 'Mail' })
  })

  it('PATCH 404s when the dataset is gone', async () => {
    vi.mocked(updateDataset).mockResolvedValue(null as any)
    expect((await PATCH(req(`/${ID}`, 'PATCH', {}), ctx)).status).toBe(404)
  })

  it('DELETE is gated on marketing:write', async () => {
    deny()
    expect((await DELETE(req(`/${ID}`, 'DELETE'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(deleteDataset).not.toHaveBeenCalled()
  })

  it('DELETE removes, or 404s', async () => {
    vi.mocked(deleteDataset).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await (await DELETE(req(`/${ID}`, 'DELETE'), ctx)).json()).toEqual({ ok: true })
    expect((await DELETE(req(`/${ID}`, 'DELETE'), ctx)).status).toBe(404)
  })
})

describe('datasets/[id]/sync', () => {
  it('is gated on marketing:write', async () => {
    deny()
    expect((await SYNC(req(`/${ID}/sync`, 'POST'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(syncDataset).not.toHaveBeenCalled()
  })

  it('syncs now; 404 for a bad id; 500 on failure', async () => {
    vi.mocked(syncDataset).mockResolvedValueOnce({ added: 1 } as any).mockRejectedValueOnce(new Error('boom'))
    expect(await (await SYNC(req(`/${ID}/sync`, 'POST'), ctx)).json()).toEqual({ sync: { added: 1 } })
    expect((await SYNC(req('/x/sync', 'POST'), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await SYNC(req(`/${ID}/sync`, 'POST'), ctx)).status).toBe(500)
  })
})

describe('datasets/[id]/rows', () => {
  it('every method is gated on marketing:write', async () => {
    deny()
    expect((await ROW_POST(req(`/${ID}/rows`, 'POST', {}), ctx)).status).toBe(403)
    expect((await ROW_PATCH(req(`/${ID}/rows`, 'PATCH', { id: ROW }), ctx)).status).toBe(403)
    expect((await ROW_DELETE(req(`/${ID}/rows?row=${ROW}`, 'DELETE'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(saveRow).not.toHaveBeenCalled()
    expect(deleteRow).not.toHaveBeenCalled()
  })

  it('POST adds a row with cleaned input', async () => {
    vi.mocked(saveRow).mockResolvedValue({ id: ROW } as any)
    const res = await ROW_POST(req(`/${ID}/rows`, 'POST', { name: 'Ann', consent: 'bogus', fields: { a: 'b', c: 1 } }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ contact: { id: ROW } })
    expect(saveRow).toHaveBeenCalledWith(ID, null, expect.objectContaining({ name: 'Ann', email: null, consent: undefined, fields: { a: 'b' } }))
  })

  it('PATCH edits a row; 404 without a valid row id', async () => {
    vi.mocked(saveRow).mockResolvedValue({ id: ROW } as any)
    expect((await ROW_PATCH(req(`/${ID}/rows`, 'PATCH', { id: ROW, consent: 'opted_out' }), ctx)).status).toBe(200)
    expect(saveRow).toHaveBeenCalledWith(ID, ROW, expect.objectContaining({ consent: 'opted_out' }))
    expect((await ROW_PATCH(req(`/${ID}/rows`, 'PATCH', { id: 'x' }), ctx)).status).toBe(404)
  })

  it('DELETE removes a row, or 404s', async () => {
    vi.mocked(deleteRow).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await (await ROW_DELETE(req(`/${ID}/rows?row=${ROW}`, 'DELETE'), ctx)).json()).toEqual({ ok: true })
    expect((await ROW_DELETE(req(`/${ID}/rows?row=${ROW}`, 'DELETE'), ctx)).status).toBe(404)
    expect((await ROW_DELETE(req(`/${ID}/rows`, 'DELETE'), ctx)).status).toBe(404)
  })
})
