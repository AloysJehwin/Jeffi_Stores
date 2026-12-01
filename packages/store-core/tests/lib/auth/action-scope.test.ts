import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetAdminSession } = vi.hoisted(() => ({ mockGetAdminSession: vi.fn() }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: mockGetAdminSession }))

import { requireActionScope, ActionScopeError } from '@/lib/auth/action-scope'

describe('requireActionScope', () => {
  beforeEach(() => mockGetAdminSession.mockReset())

  it('returns the session when the member holds the scope', async () => {
    const session = { adminId: 'a1', role: 'staff', scopes: ['brands:write'] }
    mockGetAdminSession.mockResolvedValue(session)
    await expect(requireActionScope('brands:write')).resolves.toBe(session)
  })

  it('refuses a read-only member', async () => {
    mockGetAdminSession.mockResolvedValue({ adminId: 'a1', role: 'staff', scopes: ['brands:read'] })
    await expect(requireActionScope('brands:write')).rejects.toBeInstanceOf(ActionScopeError)
  })

  it('refuses without a session', async () => {
    mockGetAdminSession.mockResolvedValue(null)
    await expect(requireActionScope('brands:write')).rejects.toThrow('Insufficient permissions')
  })

  it('treats a session with no scopes as having none', async () => {
    mockGetAdminSession.mockResolvedValue({ adminId: 'a1', role: 'staff' })
    await expect(requireActionScope('brands:write')).rejects.toBeInstanceOf(ActionScopeError)
  })
})
