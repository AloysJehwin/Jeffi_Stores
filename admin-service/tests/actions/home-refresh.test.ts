import { describe, it, expect, vi, beforeEach } from 'vitest'

const homeAuth = vi.fn()
const loadHomeSnapshot = vi.fn()
vi.mock('@/lib/admin/home/auth', () => ({ homeAuth: () => homeAuth() }))
vi.mock('@/lib/admin/home/snapshot', () => ({ loadHomeSnapshot: (...a: unknown[]) => loadHomeSnapshot(...a) }))

import { refreshHome } from '@admin/app/(admin)/admin/home/actions'

beforeEach(() => {
  homeAuth.mockReset()
  loadHomeSnapshot.mockReset().mockResolvedValue({ alerts: [] })
})

describe('refreshHome', () => {
  it('returns nothing for a caller with no session', async () => {
    homeAuth.mockResolvedValue(null)
    await expect(refreshHome()).resolves.toBeNull()
    expect(loadHomeSnapshot).not.toHaveBeenCalled()
  })
  it('reads the snapshot with the caller own role and scopes, so each card checks its own scope', async () => {
    homeAuth.mockResolvedValue({ role: 'manager', scopes: ['orders:read'], displayName: 'Asha' })
    await expect(refreshHome()).resolves.toEqual({ alerts: [] })
    expect(loadHomeSnapshot).toHaveBeenCalledWith({ role: 'manager', scopes: ['orders:read'], displayName: 'Asha' }, expect.any(Function))
  })
})
