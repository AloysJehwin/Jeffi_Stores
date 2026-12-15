import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({ listEcomAccounts: vi.fn() }))

import { GET } from '@controller/app/api/(controller)/controller/marketing/google-ads/accounts/route'
import { requireController } from '@/lib/controller-auth/gate'
import { listEcomAccounts } from '@controller/lib/marketing/google-ads/account'

const get = () => GET(new NextRequest('http://localhost/api/controller/marketing/google-ads/accounts'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1' } as any)
})

describe('marketing/google-ads/accounts', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(listEcomAccounts).not.toHaveBeenCalled()
  })

  it('lists the accounts the sign-in reaches, or 502s', async () => {
    vi.mocked(listEcomAccounts).mockResolvedValue({ accounts: [{ customerId: '1234567890' }], skipped: [] } as any)
    expect((await (await get()).json()).accounts).toHaveLength(1)
    vi.mocked(listEcomAccounts).mockRejectedValue(new Error('token revoked'))
    const res = await get()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('token revoked')
  })
})
