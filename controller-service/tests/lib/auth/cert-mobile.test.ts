import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ row: null as any, sql: '' }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string) => {
    h.sql = sql
    return h.row
  }),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn(), lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ platformBrandName: () => 'Jeffi' }))
vi.mock('@/lib/auth/admin-mobile', () => ({ activeAdminByEmail: vi.fn() }))

import { controllerCertRefusal } from '@controller/lib/auth/cert-mobile'

const NOT_ACTIVE = 'Your controller access is not active. Ask an administrator.'
const member = (p: any) => ({ status: 'active', invite_open: false, ended: false, ...p })

beforeEach(() => {
  h.row = null
})

describe('controllerCertRefusal', () => {
  it('lets members who can sign in download', async () => {
    h.row = member({ status: 'active' })
    expect(await controllerCertRefusal('A@b.co')).toBeNull()
    h.row = member({ status: 'onboarding' })
    expect(await controllerCertRefusal('a@b.co')).toBeNull()
    expect(h.sql).toContain('lower(email) = lower($1)')
  })

  it('lets an invited member with an open invitation download (the controller needs the certificate to accept it)', async () => {
    h.row = member({ status: 'invited', invite_open: true })
    expect(await controllerCertRefusal('a@b.co')).toBeNull()
  })

  it('asks for a new invitation once it has expired', async () => {
    h.row = member({ status: 'invited', invite_open: false })
    expect(await controllerCertRefusal('a@b.co')).toBe('Your controller invitation has expired. Ask an administrator to resend it.')
  })

  it('refuses suspended, removed, past-end-date and unknown members', async () => {
    for (const p of [{ status: 'suspended' }, { status: 'removed' }, { ended: true }, { status: 'invited', invite_open: true, ended: true }]) {
      h.row = member(p)
      expect(await controllerCertRefusal('a@b.co')).toBe(NOT_ACTIVE)
    }
    h.row = null
    expect(await controllerCertRefusal('nobody@b.co')).toBe(NOT_ACTIVE)
  })
})
