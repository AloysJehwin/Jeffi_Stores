import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))

import { controlsOwner } from '@admin/app/api/(admin)/admin/controls/access'
import { authenticateAdmin } from '@/lib/auth/jwt'

const req = () => new NextRequest('http://localhost/api/admin/controls')
const as = (role: string, scopes: string[] = ['controls:read', 'controls:write']) =>
  vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', email: 'o@shop.test', role, scopes } as any)

beforeEach(() => vi.clearAllMocks())

describe('controlsOwner', () => {
  it('lets the store owner through with the scope of the plan', async () => {
    as('super_admin')
    const gate = await controlsOwner(req(), 'controls:write')
    expect(gate.denied).toBeUndefined()
    expect(gate.admin?.adminId).toBe('a1')
  })

  it('401 without a session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await controlsOwner(req(), 'controls:read')).denied?.status).toBe(401)
  })

  it.each([
    ['a manager holding the controls scopes', 'admin'],
    ['a staff member', 'moderator'],
    ['a controller session', 'administrator'],
    ['an API key', 'service_account'],
  ])('403 owner_only for %s', async (_who, role) => {
    as(role)
    const denied = (await controlsOwner(req(), 'controls:read')).denied!
    expect(denied.status).toBe(403)
    expect((await denied.json()).code).toBe('owner_only')
  })

  it('403 for the owner whose plan has no Controls', async () => {
    as('super_admin', ['products:read'])
    expect((await controlsOwner(req(), 'controls:write')).denied?.status).toBe(403)
  })
})
