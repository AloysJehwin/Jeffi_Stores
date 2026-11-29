import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ headers: {} as Record<string, string>, session: null as Record<string, unknown> | null }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.headers) }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: async () => h.session }))

import { AuditAccessError, PLATFORM_AUDIT_SCOPE, assertAuditAccess, auditCaller, platformAuditRefusal, requestAuditRefusal } from '@/lib/platform-audit/access'

const OWNER = { id: 'a1', email: 'admin@jeffistores.in', role: 'administrator', tenantId: null, scopes: [] }
const SESSION = { adminId: 'a1', email: 'admin@jeffistores.in', role: 'administrator', tenantId: null, scopes: [] }

beforeEach(() => {
  h.headers = { host: 'controller.jeffistores.in' }
  h.session = SESSION
  delete process.env.CONTROLLER_OWNER_EMAILS
})

describe('platformAuditRefusal', () => {
  it('follows the controller gate today', () => {
    expect(platformAuditRefusal(OWNER)).toBeNull()
    expect(platformAuditRefusal({ ...OWNER, email: 'staff@jeffistores.in' })).toBe('not_owner')
    expect(platformAuditRefusal({ ...OWNER, role: 'manager' })).toBe('not_administrator')
    expect(platformAuditRefusal({ ...OWNER, tenantId: '11111111-1111-1111-1111-111111111111' })).toBe('tenant_scoped')
    expect(platformAuditRefusal(null)).toBe('credential')
  })

  it('names the scope Team & access will grant', () => {
    expect(PLATFORM_AUDIT_SCOPE).toBe('audit:read')
  })

  it('resolves the caller from the session in one place', async () => {
    await expect(auditCaller()).resolves.toEqual(OWNER)
    h.session = { adminId: 'a2', role: 'manager', scopes: undefined }
    await expect(auditCaller()).resolves.toEqual({ id: 'a2', email: null, role: 'manager', tenantId: null, scopes: [] })
    h.session = null
    await expect(auditCaller()).resolves.toBeNull()
  })
})

describe('requestAuditRefusal', () => {
  it('allows a controller owner on the controller host', async () => {
    await expect(requestAuditRefusal()).resolves.toBeNull()
    await expect(assertAuditAccess()).resolves.toBeUndefined()
  })

  it('refuses any other host, even for the owner (the shared admin routes serve this list)', async () => {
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

  it('refuses without a session or for a non-owner', async () => {
    h.session = null
    await expect(requestAuditRefusal()).resolves.toBe('credential')
    h.session = { ...SESSION, email: 'someone@else.in' }
    const err = await assertAuditAccess().catch(e => e)
    expect(err).toBeInstanceOf(AuditAccessError)
    expect(err.reason).toBe('not_owner')
  })
})
