import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetTenantPlan, mockQueryOne } = vi.hoisted(() => ({
  mockGetTenantPlan: vi.fn(),
  mockQueryOne: vi.fn(),
}))

vi.mock('@/lib/auth/plan-gate', () => ({ getTenantPlan: mockGetTenantPlan }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: mockQueryOne, queryMany: vi.fn() }))

import { resolveSession } from '@/lib/auth/auth-sessions'
import { EVERY_PLAN_SCOPE_KEYS, TENANT_SCOPE_KEYS } from '@/lib/auth/scopes'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import crypto from 'crypto'

const TOKEN = crypto.randomBytes(32).toString('hex')
const GRANTED = ['dashboard:read', 'settings:read', 'products:read', 'products:write', 'invoices:read', 'labels:read']
const BASIC = new Set(['products:read', 'products:write'])
// The Owner areas (Team, credentials) come with the owner role on every plan.
const withOwner = (keys: string[]) => [...keys, ...EVERY_PLAN_SCOPE_KEYS].sort()

function row(tenantId: string | null) {
  return {
    id: 'sess-1',
    principal_type: 'admin',
    principal_id: 'a-1',
    revoked_at: null,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    last_seen_at: new Date().toISOString(),
    role: 'super_admin',
    scopes: GRANTED,
    cert_cn: null,
    approval_status: null,
    tenant_id: tenantId,
    user_agent: null,
    accept_lang: null,
    ua_platform: null,
    ip_net: null,
    fp_hash: null,
    email: 'owner@acme.test',
    first_name: 'Acme',
    last_name: 'Owner',
  }
}

describe('a session carries the plan entitlement, not the raw grant', () => {
  beforeEach(() => {
    mockQueryOne.mockReset()
    mockGetTenantPlan.mockReset()
  })

  it('narrows a tenant session to the scopes its plan sells', async () => {
    mockQueryOne.mockResolvedValue(row('t-1'))
    mockGetTenantPlan.mockResolvedValue({ plan: 'basic', scopes: BASIC })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(withOwner(['products:read', 'products:write']))
  })

  it('gives a Manager on the same plan no Owner area', async () => {
    mockQueryOne.mockResolvedValue({ ...row('t-1'), role: 'admin', scopes: [...GRANTED, 'team:write', 'credentials:read'] })
    mockGetTenantPlan.mockResolvedValue({ plan: 'basic', scopes: BASIC })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(['products:read', 'products:write'])
  })

  it("narrows a session with no tenant (Jeffi Stores) to its own plan, like any store", async () => {
    mockQueryOne.mockResolvedValue({ ...row(null), role: 'admin' })
    mockGetTenantPlan.mockResolvedValue({ plan: 'enterprise', scopes: new Set(['dashboard:read', 'products:read', 'invoices:read']) })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(['dashboard:read', 'invoices:read', 'products:read'])
    expect(mockGetTenantPlan).toHaveBeenCalledWith(FLAGSHIP_TENANT_ID)
  })

  it('gives the flagship owner every store scope its Enterprise plan sells', async () => {
    mockQueryOne.mockResolvedValue(row(null))
    mockGetTenantPlan.mockResolvedValue({ plan: 'enterprise', scopes: new Set(TENANT_SCOPE_KEYS) })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual([...TENANT_SCOPE_KEYS].sort())
    expect(s!.lockedScopes).toEqual([])
    expect(mockGetTenantPlan).toHaveBeenCalledWith(FLAGSHIP_TENANT_ID)
  })

  it('reads a leftover administrator row as the store owner', async () => {
    mockQueryOne.mockResolvedValue({ ...row(null), role: 'administrator' })
    mockGetTenantPlan.mockResolvedValue({ plan: 'enterprise', scopes: new Set(TENANT_SCOPE_KEYS) })
    const s = await resolveSession(TOKEN)
    expect(s!.role).toBe('super_admin')
    expect(s!.scopes.sort()).toEqual([...TENANT_SCOPE_KEYS].sort())
  })

  it("locks what a store owner's role grants but the plan doesn't sell", async () => {
    mockQueryOne.mockResolvedValue(row('t-1'))
    mockGetTenantPlan.mockResolvedValue({ plan: 'basic', scopes: BASIC })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(withOwner([...BASIC]))
    expect(s!.lockedScopes).toContain('campaigns:read')
    expect(s!.lockedScopes).not.toContain('products:read')
    expect(s!.lockedScopes!.every(k => TENANT_SCOPE_KEYS.includes(k))).toBe(true)
  })

  it('neither grants nor locks a scope the store country rules out', async () => {
    mockQueryOne.mockResolvedValue(row('t-1'))
    const regionMasked = new Set(['gst:read', 'amazon:read'])
    mockGetTenantPlan.mockResolvedValue({ plan: 'basic', scopes: new Set([...BASIC, 'gst:read']), regionMasked })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(withOwner([...BASIC]))
    expect(s!.lockedScopes).toContain('campaigns:read')
    for (const k of regionMasked) expect(s!.lockedScopes).not.toContain(k)
  })

  it('fails closed to the safe core when the control plane cannot be reached', async () => {
    mockQueryOne.mockResolvedValue(row('t-1'))
    mockGetTenantPlan.mockRejectedValue(new Error('control plane unreachable'))
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(withOwner(['dashboard:read', 'settings:read']))
  })

  it('fails closed to the safe core on an empty plan rather than over-granting', async () => {
    mockQueryOne.mockResolvedValue(row('t-1'))
    mockGetTenantPlan.mockResolvedValue({ plan: 'basic', scopes: new Set() })
    const s = await resolveSession(TOKEN)
    expect(s!.scopes.sort()).toEqual(withOwner(['dashboard:read', 'settings:read']))
  })
})
