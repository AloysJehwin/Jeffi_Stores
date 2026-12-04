import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/secrets', () => ({ listSecretNames: m.list }))

import * as route from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/secrets/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = () => route.GET(new NextRequest('http://localhost/x'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockReturnValue(['API_KEY'])
})

describe('GET /workflows/secrets', () => {
  it('lists names for the platform only', async () => {
    expect(await (await get()).json()).toEqual({ secrets: ['API_KEY'] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
  })

  it('has no write method', () => {
    expect(route).not.toHaveProperty('POST')
  })
})
