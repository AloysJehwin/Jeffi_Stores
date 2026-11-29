import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({ getAdminSession: vi.fn() }))
vi.mock('@/lib/auth/admin-auth', () => m)

import { controllerViewer } from '@controller/lib/auth/controller-viewer'

const OWNER = 'owner@jeffi.test'
const session = (o: Record<string, unknown> = {}) => ({ email: OWNER, role: 'administrator', tenantId: null, ...o })
const saved = process.env.CONTROLLER_OWNER_EMAILS

beforeEach(() => {
  process.env.CONTROLLER_OWNER_EMAILS = `${OWNER}, second@jeffi.test`
})
afterEach(() => {
  if (saved === undefined) delete process.env.CONTROLLER_OWNER_EMAILS
  else process.env.CONTROLLER_OWNER_EMAILS = saved
})

describe('controllerViewer', () => {
  it('is null without a session', async () => {
    m.getAdminSession.mockResolvedValue(null)
    expect(await controllerViewer()).toBeNull()
  })

  it('is null for a session without an email', async () => {
    m.getAdminSession.mockResolvedValue(session({ email: undefined }))
    expect(await controllerViewer()).toBeNull()
  })

  it('is null for a tenant-scoped session', async () => {
    m.getAdminSession.mockResolvedValue(session({ tenantId: 'tenant-1' }))
    expect(await controllerViewer()).toBeNull()
  })

  it('is null for a non-administrator role', async () => {
    m.getAdminSession.mockResolvedValue(session({ role: 'manager' }))
    expect(await controllerViewer()).toBeNull()
  })

  it('is null for an administrator who is not an owner', async () => {
    m.getAdminSession.mockResolvedValue(session({ email: 'other@jeffi.test' }))
    expect(await controllerViewer()).toBeNull()
  })

  it('returns email and displayName for an owner administrator', async () => {
    m.getAdminSession.mockResolvedValue(session({ displayName: 'Asha Rao', first_name: 'A', last_name: 'R' }))
    expect(await controllerViewer()).toEqual({ email: OWNER, name: 'Asha Rao' })
  })

  it('matches the owner email case-insensitively', async () => {
    m.getAdminSession.mockResolvedValue(session({ email: 'Owner@Jeffi.Test', displayName: 'Asha' }))
    expect(await controllerViewer()).toEqual({ email: 'Owner@Jeffi.Test', name: 'Asha' })
  })

  it('falls back to first and last name', async () => {
    m.getAdminSession.mockResolvedValue(session({ displayName: '', first_name: 'Asha', last_name: 'Rao' }))
    expect(await controllerViewer()).toEqual({ email: OWNER, name: 'Asha Rao' })
  })

  it('uses a lone first name without a stray space', async () => {
    m.getAdminSession.mockResolvedValue(session({ first_name: 'Asha' }))
    expect(await controllerViewer()).toEqual({ email: OWNER, name: 'Asha' })
  })

  it('falls back to the email when there is no name', async () => {
    m.getAdminSession.mockResolvedValue(session())
    expect(await controllerViewer()).toEqual({ email: OWNER, name: OWNER })
  })
})
