import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ controllerPageScope: vi.fn() }))
vi.mock('@/lib/controller-auth/page', () => m)

import { controllerViewer } from '@controller/lib/auth/controller-viewer'

beforeEach(() => m.controllerPageScope.mockReset())

describe('controllerViewer', () => {
  it('is null without a controller session or the overview scope', async () => {
    m.controllerPageScope.mockResolvedValue(null)
    expect(await controllerViewer()).toBeNull()
    expect(m.controllerPageScope).toHaveBeenCalledWith('overview:read')
  })

  it('returns email and name for a member', async () => {
    m.controllerPageScope.mockResolvedValue({ email: 'owner@jeffi.test', name: 'Asha Rao' })
    expect(await controllerViewer()).toEqual({ email: 'owner@jeffi.test', name: 'Asha Rao' })
  })

  it('falls back to the email when the member has no name', async () => {
    m.controllerPageScope.mockResolvedValue({ email: 'owner@jeffi.test', name: null })
    expect(await controllerViewer()).toEqual({ email: 'owner@jeffi.test', name: 'owner@jeffi.test' })
  })
})
