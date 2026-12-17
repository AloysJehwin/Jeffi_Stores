import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ add: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@controller/lib/outreach/places/leads', () => ({ addFromSearch: m.add }))
vi.mock('@controller/lib/outreach/import', () => ({
  ImportError: class ImportError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  },
}))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/places/add/route'
import { PlacesError } from '@controller/lib/outreach/places/client'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/lists/places/add'
const json = (body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const SEARCH = '11111111-2222-4333-8444-555555555555'
const LIST = '11111111-2222-4333-8444-666666666666'
const AGENT = '11111111-2222-4333-8444-777777777777'
const PLACE = 'ChIJplace000001'
const actor = { id: 'a1', label: 'admin:a1' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.add.mockResolvedValue({ list: { id: LIST }, summary: { total: 1, inserted: 1, updated: 0, rejected: 0, rejections: [] } })
})

describe('POST /api/admin/ecom/outreach/lists/places/add', () => {
  it('needs outreach write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(json({ searchId: SEARCH, placeIds: [PLACE], listId: LIST }))).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(json({ searchId: SEARCH, placeIds: [PLACE], listId: LIST }))).status).toBe(403)
    expect(m.add).not.toHaveBeenCalled()
  })

  it('adds to an existing list', async () => {
    const res = await POST(json({ searchId: SEARCH, placeIds: [PLACE], listId: LIST }))
    expect(res.status).toBe(201)
    expect(m.add).toHaveBeenCalledWith({ searchId: SEARCH, placeIds: [PLACE], listId: LIST, name: null, skillId: null, actor })
    expect((await res.json()).summary.inserted).toBe(1)
  })

  it('adds to a new list for the default or a named agent', async () => {
    await POST(json({ searchId: SEARCH, placeIds: [PLACE], name: 'Raipur hardware', agentId: 'default' }))
    expect(m.add).toHaveBeenLastCalledWith(expect.objectContaining({ listId: null, name: 'Raipur hardware', skillId: null }))
    await POST(json({ searchId: SEARCH, placeIds: [PLACE], name: 'Raipur hardware', agentId: AGENT }))
    expect(m.add).toHaveBeenLastCalledWith(expect.objectContaining({ skillId: AGENT }))
  })

  it.each([
    ['no list or name', { searchId: SEARCH, placeIds: [PLACE] }],
    ['a bad search id', { searchId: 'x', placeIds: [PLACE], listId: LIST }],
    ['nothing ticked', { searchId: SEARCH, placeIds: [], listId: LIST }],
    ['a short place id', { searchId: SEARCH, placeIds: ['abc'], listId: LIST }],
    ['more than a search returns', { searchId: SEARCH, placeIds: Array.from({ length: 61 }, (_, i) => `${PLACE}${i}`), listId: LIST }],
    ['an agent id that is not one', { searchId: SEARCH, placeIds: [PLACE], name: 'x', agentId: 'not-an-id' }],
  ])('400s %s', async (_why, body) => {
    expect((await POST(json(body))).status).toBe(400)
    expect(m.add).not.toHaveBeenCalled()
  })

  it('passes PlacesError statuses through and 500s anything else', async () => {
    m.add.mockRejectedValueOnce(new PlacesError('This search is older than 24 hours and its results were cleared. Search again.', 410))
    const gone = await POST(json({ searchId: SEARCH, placeIds: [PLACE], listId: LIST }))
    expect(gone.status).toBe(410)
    expect((await gone.json()).error).toMatch(/Search again/)
    m.add.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(json({ searchId: SEARCH, placeIds: [PLACE], listId: LIST }))).status).toBe(500)
  })
})
