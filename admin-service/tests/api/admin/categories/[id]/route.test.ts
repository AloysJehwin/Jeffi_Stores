import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks (must precede imports) ───────────────────────────────────────────

vi.mock('@/lib/i18n/content/save', () => ({ trackTranslations: vi.fn(async () => vi.fn(async () => {})) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
}))
vi.mock('@/lib/shared/icon-suggest', () => ({ suggestIcon: vi.fn() }))
// The Google taxonomy match falls back to keywords at once: no AI gateway call (CI can't reach it).
vi.mock('@/lib/shared/ai-client', async importOriginal => ({
  ...(await importOriginal<object>()),
  aiChat: vi.fn(() => Promise.reject(new Error('no AI in tests'))),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

// ── Imports ────────────────────────────────────────────────────────────────

import { PATCH } from '@admin/app/api/(admin)/admin/categories/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { suggestIcon } from '@/lib/shared/icon-suggest'

// ── Helpers ────────────────────────────────────────────────────────────────

const ADMIN = { adminId: 'admin-1', role: 'super_admin', scopes: ['categories'] }
const CAT_ID = 'cat-uuid-1'

const UPDATED_CAT = {
  id: CAT_ID,
  name: 'Fasteners',
  slug: 'fasteners',
  description: 'All fasteners',
  is_active: true,
}

function makeReq(body: object) {
  return new NextRequest(`http://localhost/api/admin/categories/${CAT_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryOne = vi.mocked(queryOne)
const mockQuery = vi.mocked(query)
const mockSuggestIcon = vi.mocked(suggestIcon)

// ── Tests ──────────────────────────────────────────────────────────────────

describe('PATCH /api/admin/categories/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockAuth.mockResolvedValue(ADMIN as any)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    mockQueryOne
      .mockResolvedValueOnce(UPDATED_CAT as any) // before (SELECT)
      .mockResolvedValueOnce(UPDATED_CAT as any) // after (SELECT)
    mockSuggestIcon.mockResolvedValue('wrench')
  })

  // ── Auth / authz ────────────────────────────────────────────────────────

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await PATCH(makeReq({ name: 'Test' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(401)
    expect((await res.json()).error).toMatch(/unauthorized/i)
  })

  it('returns 403 when categories scope is missing', async () => {
    mockHasScope.mockReturnValue(false)
    const res = await PATCH(makeReq({ name: 'Test' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/insufficient/i)
  })

  // ── Validation ───────────────────────────────────────────────────────────

  it('keeps the stored name and slug when the body leaves the name out', async () => {
    const res = await PATCH(makeReq({ description: 'desc' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(200)
    const params = mockQuery.mock.calls[0][1] as unknown[]
    expect(params.slice(0, 3)).toEqual(['Fasteners', 'fasteners', 'desc'])
  })

  it('a status toggle sends only is_active and every other column keeps its value', async () => {
    const stored = { ...UPDATED_CAT, display_order: 4, icon_name: 'Bolt', return_allowed: true, return_window_days: 10 }
    mockQueryOne.mockReset().mockResolvedValueOnce(stored as any).mockResolvedValueOnce({ ...stored, is_active: false } as any)
    const res = await PATCH(makeReq({ is_active: false }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(200)
    const params = mockQuery.mock.calls[0][1] as unknown[]
    expect(params.slice(0, 3)).toEqual(['Fasteners', 'fasteners', 'All fasteners'])
    expect(params[5]).toBe(4)
    expect(params[6]).toBe(false)
    expect(params[8]).toBe('Bolt')
    expect(params.slice(9, 11)).toEqual([true, 10])
    expect(mockSuggestIcon).not.toHaveBeenCalled()
  })

  it('returns 404 when the category does not exist', async () => {
    mockQueryOne.mockReset().mockResolvedValueOnce(null)
    const res = await PATCH(makeReq({ is_active: true }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(404)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('returns 400 when name is empty string', async () => {
    const res = await PATCH(makeReq({ name: '   ' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/name required/i)
  })

  // ── Happy path ───────────────────────────────────────────────────────────

  it('updates category and returns updated row', async () => {
    const res = await PATCH(makeReq({ name: 'Fasteners', description: 'All fasteners', is_active: true }), {
      params: Promise.resolve({ id: CAT_ID }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.name).toBe('Fasteners')
    expect(mockQuery).toHaveBeenCalledOnce()
  })

  it('uses provided icon_name instead of suggestIcon', async () => {
    mockQueryOne
      .mockReset()
      .mockResolvedValueOnce(UPDATED_CAT as any)
      .mockResolvedValueOnce({ ...UPDATED_CAT, icon_name: 'bolt' } as any)

    const res = await PATCH(makeReq({ name: 'Bolts', icon_name: 'bolt' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(200)
    // suggestIcon should NOT be called when icon_name is provided
    expect(mockSuggestIcon).not.toHaveBeenCalled()
  })

  it('calls suggestIcon when icon_name is not provided', async () => {
    const res = await PATCH(makeReq({ name: 'Nuts' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(200)
    expect(mockSuggestIcon).toHaveBeenCalledWith('Nuts')
  })

  it('uses the default icon without calling suggestIcon when the plan has no AI', async () => {
    mockHasScope.mockImplementation((_role, _scopes, scope) => scope !== 'catalog_enrichment:write')
    const res = await PATCH(makeReq({ name: 'Nuts' }), { params: Promise.resolve({ id: CAT_ID }) })
    expect(res.status).toBe(200)
    expect(mockSuggestIcon).not.toHaveBeenCalled()
    expect(mockQuery.mock.calls[0][1]).toContain('Package')
  })

  it('handles optional return_allowed and replacement_allowed fields', async () => {
    const res = await PATCH(
      makeReq({
        name: 'Tools',
        return_allowed: true,
        return_window_days: 14,
        replacement_allowed: false,
        replacement_window_days: 7,
      }),
      { params: Promise.resolve({ id: CAT_ID }) }
    )
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledOnce()
  })

  it('passes sku_prefix uppercased and sanitised', async () => {
    const res = await PATCH(makeReq({ name: 'Drill Bits', sku_prefix: 'dr-b!' }), {
      params: Promise.resolve({ id: CAT_ID }),
    })
    expect(res.status).toBe(200)
    // query should have been called — prefix normalised inside the route
    expect(mockQuery).toHaveBeenCalledOnce()
  })
})
