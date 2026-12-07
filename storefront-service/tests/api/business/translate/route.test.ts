import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuthenticateBusiness = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/jwt', () => ({ authenticateBusiness: mockAuthenticateBusiness }))
vi.mock('@/lib/i18n/content/on-demand', async () => ({
  onDemandQuery: (await vi.importActual<typeof import('@/lib/i18n/content/on-demand-shared')>('@/lib/i18n/content/on-demand-shared')).onDemandQuery,
  onDemandSource: vi.fn(),
  translateOnDemand: vi.fn(),
}))

import { GET } from '@storefront/app/api/(public)/business/translate/route'
import { onDemandSource, translateOnDemand } from '@/lib/i18n/content/on-demand'

const ID = '11111111-2222-3333-4444-555555555555'
const get = (qs: string) => GET(new Request(`http://localhost/api/business/translate?${qs}`) as never)

describe('GET /api/business/translate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthenticateBusiness.mockResolvedValue({ userId: 'biz-1' })
    vi.mocked(onDemandSource).mockResolvedValue({ text: 'We can do 5% off', buyer: 'biz-1' })
    vi.mocked(translateOnDemand).mockResolvedValue('हम 5% छूट दे सकते हैं')
  })

  it("translates the store's message on the buyer's own RFQ", async () => {
    const res = await get(`kind=rfq_message&id=${ID}&locale=hi`)
    expect(await res.json()).toEqual({ text: 'हम 5% छूट दे सकते हैं' })
    expect(translateOnDemand).toHaveBeenCalledWith('We can do 5% off', 'hi')
  })

  it('needs a business sign-in', async () => {
    mockAuthenticateBusiness.mockResolvedValue(null)
    expect((await get(`kind=rfq_message&id=${ID}&locale=hi`)).status).toBe(401)
    expect(onDemandSource).not.toHaveBeenCalled()
  })

  it("hides another buyer's text as not found, with a code", async () => {
    vi.mocked(onDemandSource).mockResolvedValue({ text: 'x', buyer: 'biz-2' })
    const res = await get(`kind=rfq_admin_note&id=${ID}&locale=hi`)
    expect(res.status).toBe(404)
    expect((await res.json()).code).toBe('NOT_FOUND')
    expect(translateOnDemand).not.toHaveBeenCalled()
  })

  it('rejects a bad request and reports a failed translation', async () => {
    expect((await get('kind=rfq_message&id=nope&locale=hi')).status).toBe(400)
    vi.mocked(translateOnDemand).mockResolvedValue(null)
    expect((await get(`kind=rfq_message&id=${ID}&locale=hi`)).status).toBe(502)
  })
})
