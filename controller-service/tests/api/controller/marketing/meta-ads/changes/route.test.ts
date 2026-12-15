import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/change-log', () => ({ listEcomMetaChanges: vi.fn(async () => [{ id: '1', status: 'validated' }]) }))

import { GET } from '@controller/app/api/(controller)/controller/marketing/meta-ads/changes/route'
import { requireController } from '@/lib/controller-auth/gate'
import { listEcomMetaChanges } from '@controller/lib/marketing/meta-ads/change-log'

const get = (qs = '') => GET(new NextRequest(`http://localhost/api/controller/marketing/meta-ads/changes${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/changes', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listEcomMetaChanges).not.toHaveBeenCalled()
  })

  it('lists the change log', async () => {
    expect((await (await get('?limit=20')).json()).rows).toHaveLength(1)
    expect(listEcomMetaChanges).toHaveBeenCalledWith(20)
  })
})
