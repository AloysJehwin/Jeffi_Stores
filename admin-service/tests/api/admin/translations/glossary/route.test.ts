import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const requireAdminScope = vi.fn()
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: (...a: unknown[]) => requireAdminScope(...a) }))
vi.mock('@/lib/i18n/content/glossary', () => ({ GLOSSARY_FILTERS: ['all', 'review', 'missing', 'human'], listGlossary: vi.fn() }))
vi.mock('@/lib/i18n/content/admin', () => ({ aiTranslationAllowed: async () => true, aiPricer: async () => (chars: number) => chars / 100 }))

import { GET } from '@admin/app/api/(admin)/admin/translations/glossary/route'
import { listGlossary } from '@/lib/i18n/content/glossary'

const get = (qs = '') => new NextRequest(`http://localhost/api/admin/translations/glossary${qs}`)

describe('/api/admin/translations/glossary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['products:read'] })
    vi.mocked(listGlossary).mockResolvedValue({ locales: { source: 'en', targets: ['hi'] }, terms: [], total: 0, page: 1, pageSize: 50 } as never)
  })

  it('needs products:read', async () => {
    requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await GET(get())).status).toBe(403)
    expect(requireAdminScope.mock.calls[0][1]).toBe('products:read')
    expect(listGlossary).not.toHaveBeenCalled()
  })

  it('passes the search, language, filter and page through', async () => {
    const res = await GET(get('?q=steel&locale=hi&filter=review&page=3'))
    expect(res.status).toBe(200)
    expect(listGlossary).toHaveBeenCalledWith({ q: 'steel', locale: 'hi', filter: 'review', page: 3 })
    expect((await res.json()).locales.targets).toEqual(['hi'])
  })

  it('adds what AI translating each term would cost', async () => {
    vi.mocked(listGlossary).mockResolvedValue({ locales: { source: 'en', targets: ['hi'] }, terms: [{ id: 'blue', text: 'Blue', translations: {} }], total: 1, page: 1, pageSize: 50 } as never)
    expect(await (await GET(get())).json()).toMatchObject({ ai: true, terms: [{ id: 'blue', priceInr: 0.04 }] })
  })

  it('falls back to all terms on the first page for unknown values', async () => {
    await GET(get('?filter=drop&page=x'))
    expect(listGlossary).toHaveBeenCalledWith({ q: '', locale: null, filter: 'all', page: 1 })
  })
})
