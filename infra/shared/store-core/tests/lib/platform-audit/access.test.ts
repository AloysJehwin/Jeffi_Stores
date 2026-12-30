import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ headers: {} as Record<string, string>, session: null as Record<string, unknown> | null }))
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.headers) }))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageSession: async () => h.session }))

import { AuditAccessError, PLATFORM_AUDIT_SCOPE, assertAuditAccess, auditCaller, platformAuditRefusal, requestAuditRefusal } from '@/lib/platform-audit/access'

const MEMBER = { id: 'u1', email: 'admin@jeffistores.in', role: 'administrator' }
const SESSION = { userId: 'u1', email: 'admin@jeffistores.in', role: 'administrator' }

beforeEach(() => {
  h.headers = { host: 'controller.jeffistores.in' }
  h.session = SESSION
})

describe('platformAuditRefusal', () => {
  it('needs the audit:read scope of the member role', () => {
    expect(PLATFORM_AUDIT_SCOPE).toBe('audit:read')
    expect(platformAuditRefusal(MEMBER)).toBeNull()
    expect(platformAuditRefusal({ ...MEMBER, role: 'manager' })).toBeNull()
    expect(platformAuditRefusal({ ...MEMBER, role: 'viewer' })).toBe('scope')
    expect(platformAuditRefusal({ ...MEMBER, role: 'support' })).toBe('scope')
    expect(platformAuditRefusal(null)).toBe('credential')
  })

  it('resolves the caller from the controller session in one place', async () => {
    await expect(auditCaller()).resolves.toEqual(MEMBER)
    h.session = null
    await expect(auditCaller()).resolves.toBeNull()
  })
})

describe('requestAuditRefusal', () => {
  it('allows a controller member with audit access on the controller host', async () => {
    await expect(requestAuditRefusal()).resolves.toBeNull()
    await expect(assertAuditAccess()).resolves.toBeUndefined()
  })

  it('refuses any other host (the shared admin routes serve this list)', async () => {
    h.headers = { host: 'admin.jeffistores.in' }
    await expect(requestAuditRefusal()).resolves.toBe('host')
    await expect(assertAuditAccess()).rejects.toBeInstanceOf(AuditAccessError)
  })

  it('reads x-forwarded-host first', async () => {
    h.headers = { host: 'pod:3000', 'x-forwarded-host': 'controller.jeffistores.in' }
    await expect(requestAuditRefusal()).resolves.toBeNull()
    h.headers = { host: 'controller.jeffistores.in', 'x-forwarded-host': 'admin.jeffistores.in' }
    await expect(requestAuditRefusal()).resolves.toBe('host')
  })

  it('refuses without a session or for a role without audit access', async () => {
    h.session = null
    await expect(requestAuditRefusal()).resolves.toBe('credential')
    h.session = { ...SESSION, role: 'developer' }
    const err = await assertAuditAccess().catch(e => e)
    expect(err).toBeInstanceOf(AuditAccessError)
    expect(err.reason).toBe('scope')
  })
})
