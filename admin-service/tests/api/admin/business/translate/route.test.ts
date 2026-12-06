import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (key: string) => key) }))
vi.mock('@/lib/i18n/content/on-demand', async () => ({
  onDemandQuery: (await vi.importActual<typeof import('@/lib/i18n/content/on-demand-shared')>('@/lib/i18n/content/on-demand-shared')).onDemandQuery,
  onDemandSource: vi.fn(),
  translateOnDemand: vi.fn(),
}))

import { GET } from '@admin/app/api/(admin)/admin/business/translate/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { onDemandSource, translateOnDemand } from '@/lib/i18n/content/on-demand'

const ID = '11111111-2222-3333-4444-555555555555'
const get = (qs: string) => GET(new NextRequest(`http://localhost/api/admin/business/translate?${qs}`))

describe('GET /api/admin/business/translate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
    vi.mocked(onDemandSource).mockResolvedValue({ text: 'कृपया 20 डिब्बे भेजें', buyer: 'u1' })
    vi.mocked(translateOnDemand).mockResolvedValue('Please send 20 boxes')
  })

  it('translates an RFQ message for a reader of business RFQs', async () => {
    const res = await get(`kind=rfq_message&id=${ID}&locale=en`)
    expect(await res.json()).toEqual({ text: 'Please send 20 boxes' })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'business_rfqs:read')
    expect(onDemandSource).toHaveBeenCalledWith('rfq_message', ID)
    expect(translateOnDemand).toHaveBeenCalledWith('कृपया 20 डिब्बे भेजें', 'en')
  })

  it('gates quotation notes on quotations:read', async () => {
    await get(`kind=quotation_note&id=${ID}&locale=en`)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'quotations:read')
  })

  it('returns the scope rejection before reading anything', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await get(`kind=rfq_note&id=${ID}&locale=hi`)).status).toBe(403)
    expect(onDemandSource).not.toHaveBeenCalled()
  })

  it('rejects an unknown kind, a bad id or locale', async () => {
    expect((await get(`kind=order_note&id=${ID}&locale=hi`)).status).toBe(400)
    expect((await get('kind=rfq_note&id=1&locale=hi')).status).toBe(400)
    expect((await get(`kind=rfq_note&id=${ID}&locale=fr`)).status).toBe(400)
  })

  it('404s with a code when there is no text, 502s when the translation fails', async () => {
    vi.mocked(onDemandSource).mockResolvedValueOnce(null)
    const missing = await get(`kind=rfq_admin_note&id=${ID}&locale=hi`)
    expect(missing.status).toBe(404)
    expect((await missing.json()).code).toBe('NOT_FOUND')
    vi.mocked(translateOnDemand).mockResolvedValueOnce(null)
    expect((await get(`kind=rfq_item_note&id=${ID}&locale=hi`)).status).toBe(502)
  })
})
