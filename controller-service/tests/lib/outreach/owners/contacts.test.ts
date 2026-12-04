// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ cp: vi.fn(), op: vi.fn(), getOwnerById: vi.fn(), getTenantOwners: vi.fn(), byPhone: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: h.cp }),
  getOwnerById: h.getOwnerById,
  getTenantOwners: h.getTenantOwners,
  findOwnerByVerifiedPhone: h.byPhone,
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.op }) }))

import { OWNER_PROGRAM, OWNER_REFUSAL_TEXT, listStoreOwners, ownerRefOf, resolveOwnerContact, resolveTenantRef, upsertOwnerContact } from '@controller/lib/outreach/owners/contacts'

const TENANT = '11111111-1111-4111-8111-111111111111'
const OWNER = '22222222-2222-4222-8222-222222222222'
const VERIFIED = '2026-11-01T10:00:00.000Z'

const owner = (over: Record<string, unknown> = {}) => ({ id: OWNER, email: 'asha@example.com', name: ' Asha ', phone: '+919876543210', phone_verified_at: VERIFIED, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  h.getOwnerById.mockResolvedValue(owner())
  h.getTenantOwners.mockResolvedValue([{ id: OWNER }])
  h.byPhone.mockResolvedValue({ id: OWNER })
  h.cp.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM tenants')) return { rows: [{ id: TENANT, slug: 'asha-saris', display_name: 'Asha Saris' }] }
    if (sql.includes('FROM owner_tenants')) return { rows: [{ '?column?': 1 }] }
    if (sql.includes('FROM owners')) return { rows: [{ id: OWNER }] }
    return { rows: [] }
  })
  h.op.mockImplementation(async (_sql: string, p: unknown[]) => ({ rows: [{ id: 'c1', kind: 'owner', phone: p[1], business_name: p[2], tenant_id: p[4], owner_id: p[5] }] }))
})

describe('ownerRefOf', () => {
  it('is the owner and store of an owner contact, and nothing for any other contact', () => {
    expect(ownerRefOf({ kind: 'owner', owner_id: OWNER, tenant_id: TENANT })).toEqual({ ownerId: OWNER, tenantId: TENANT })
    expect(ownerRefOf({ kind: 'lead', owner_id: OWNER, tenant_id: TENANT })).toBeNull()
    expect(ownerRefOf({ kind: 'shopper', owner_id: null, tenant_id: null })).toBeNull()
    expect(ownerRefOf({ kind: 'owner', owner_id: OWNER, tenant_id: null })).toBeNull()
  })
})

describe('upsertOwnerContact', () => {
  it("makes an owner contact in the owners program from the owner's verified phone, the store's display name and both ids", async () => {
    const r = await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })
    expect(r.ok).toBe(true)
    const [sql, p] = h.op.mock.calls[0]
    expect(sql).toContain("'owner'")
    expect(sql).toContain('ON CONFLICT (program, phone) DO UPDATE')
    expect(p[0]).toBe(OWNER_PROGRAM)
    expect(OWNER_PROGRAM).toBe('owners')
    expect(p[1]).toBe('+919876543210')
    expect(p[2]).toBe('Asha Saris')
    expect(p[3]).toBe('Asha')
    expect(p[4]).toBe(TENANT)
    expect(p[5]).toBe(OWNER)
    expect(p[6]).toEqual(new Date(VERIFIED))
    expect(JSON.parse(String(p[7]))).toMatchObject({ source: 'owner_account_phone' })
  })

  it('refuses an owner whose phone is not verified, and one without a usable number', async () => {
    h.getOwnerById.mockResolvedValue(owner({ phone_verified_at: null }))
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'no_verified_phone' })
    h.getOwnerById.mockResolvedValue(owner({ phone: null }))
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'no_verified_phone' })
    h.getOwnerById.mockResolvedValue(owner({ phone: '+15551234567' }))
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'invalid_phone' })
    expect(h.op).not.toHaveBeenCalled()
  })

  it('refuses an unknown owner, an unknown store, and an owner who does not own the store', async () => {
    h.getOwnerById.mockResolvedValue(null)
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'owner_not_found' })
    h.getOwnerById.mockResolvedValue(owner())
    h.cp.mockImplementation(async () => ({ rows: [] }))
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'tenant_not_found' })
    h.cp.mockImplementation(async (sql: string) => (sql.includes('FROM tenants') ? { rows: [{ id: TENANT, slug: 's', display_name: 'S' }] } : { rows: [] }))
    expect(await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })).toEqual({ ok: false, reason: 'not_owner_of_tenant' })
    expect(h.op).not.toHaveBeenCalled()
  })

  it('keeps an existing consent and opt-out state: the update never resets them', async () => {
    await upsertOwnerContact({ ownerId: OWNER, tenantId: TENANT })
    const sql = String(h.op.mock.calls[0][0])
    expect(sql).toContain('COALESCE(outreach_contacts.consent_whatsapp_at, EXCLUDED.consent_whatsapp_at)')
    expect(sql).not.toMatch(/UPDATE SET[\s\S]*status\s*=/)
    expect(sql).not.toContain('opted_out_at')
  })
})

describe('resolveOwnerContact', () => {
  it('finds the store by slug and the owner by email', async () => {
    const r = await resolveOwnerContact({ tenant: 'asha-saris', owner: 'ASHA@example.com' })
    expect(r.ok).toBe(true)
    expect(h.cp.mock.calls.some(c => String(c[0]).includes('lower(slug)') && c[1][0] === 'asha-saris')).toBe(true)
    expect(h.cp.mock.calls.some(c => String(c[0]).includes('lower(email)') && c[1][0] === 'ASHA@example.com')).toBe(true)
  })

  it('finds the store by id and the owner by verified phone', async () => {
    const r = await resolveOwnerContact({ tenant: TENANT, owner: '98765 43210' })
    expect(r.ok).toBe(true)
    expect(h.byPhone).toHaveBeenCalledWith('98765 43210')
    expect(h.cp.mock.calls.some(c => String(c[0]).includes('WHERE id = $1') && c[1][0] === TENANT)).toBe(true)
  })

  it("takes the store's first owner when the row names none", async () => {
    const r = await resolveOwnerContact({ tenant: 'asha-saris' })
    expect(r.ok).toBe(true)
    expect(h.getTenantOwners).toHaveBeenCalledWith(TENANT)
    h.getTenantOwners.mockResolvedValue([])
    expect(await resolveOwnerContact({ tenant: 'asha-saris' })).toEqual({ ok: false, reason: 'no_owner_for_store' })
  })

  it('refuses a row with no store or an owner nobody matches, with a readable reason for each refusal', async () => {
    expect(await resolveOwnerContact({ owner: 'asha@example.com' })).toEqual({ ok: false, reason: 'tenant_not_found' })
    h.byPhone.mockResolvedValue(null)
    expect(await resolveOwnerContact({ tenant: 'asha-saris', owner: '9000000000' })).toEqual({ ok: false, reason: 'owner_not_found' })
    for (const text of Object.values(OWNER_REFUSAL_TEXT)) expect(text.length).toBeGreaterThan(10)
  })
})

describe('resolveTenantRef', () => {
  const row = (id: string, name: string) => ({ id, slug: name.toLowerCase().replace(/\s+/g, '-'), display_name: name })

  it('matches a display name ignoring case and extra whitespace when no slug matches', async () => {
    h.cp.mockImplementation(async (sql: string) => (sql.includes('regexp_replace') ? { rows: [row(TENANT, 'Nova Store')] } : { rows: [] }))
    const r = await resolveTenantRef('  nova   STORE ')
    expect(r).toEqual({ ok: true, tenant: { id: TENANT, slug: 'nova-store', name: 'Nova Store' } })
    const call = h.cp.mock.calls.find(c => String(c[0]).includes('regexp_replace'))!
    expect(call[1]).toEqual(['nova STORE'])
  })

  it('is ambiguous when several stores share the name, not found when none does', async () => {
    h.cp.mockImplementation(async (sql: string) => (sql.includes('regexp_replace') ? { rows: [row(TENANT, 'Nova'), row(OWNER, 'Nova')] } : { rows: [] }))
    expect(await resolveTenantRef('Nova')).toEqual({ ok: false, reason: 'tenant_ambiguous' })
    h.cp.mockImplementation(async () => ({ rows: [] }))
    expect(await resolveTenantRef('Nova')).toEqual({ ok: false, reason: 'tenant_not_found' })
    expect(await resolveTenantRef('   ')).toEqual({ ok: false, reason: 'tenant_not_found' })
  })

  it('lets a slug win over a name, and reports an ambiguous name from resolveOwnerContact', async () => {
    expect((await resolveTenantRef('asha-saris')).ok).toBe(true)
    expect(h.cp.mock.calls.some(c => String(c[0]).includes('regexp_replace'))).toBe(false)
    h.cp.mockImplementation(async (sql: string) => (sql.includes('regexp_replace') ? { rows: [row(TENANT, 'Nova'), row(OWNER, 'Nova')] } : { rows: [] }))
    expect(await resolveOwnerContact({ tenant: 'Nova' })).toEqual({ ok: false, reason: 'tenant_ambiguous' })
  })

  it('has readable refusal texts for the name-based reasons', () => {
    expect(OWNER_REFUSAL_TEXT.tenant_not_found).toBe('No store matches that name, slug or id')
    expect(OWNER_REFUSAL_TEXT.tenant_ambiguous).toBe('More than one store has that name; pick it from the list or give its id')
  })
})

describe('listStoreOwners', () => {
  it('returns owners in SQL order with only the last 4 digits of the phone', async () => {
    h.cp.mockImplementation(async () => ({
      rows: [
        { id: 'o1', name: 'Asha', email: 'a@x.in', phone: '+919876543210', phone_verified_at: VERIFIED },
        { id: 'o2', name: null, email: 'b@x.in', phone: '98765 43211', phone_verified_at: null },
        { id: 'o3', name: 'C', email: 'c@x.in', phone: null, phone_verified_at: VERIFIED },
      ],
    }))
    const r = await listStoreOwners(TENANT)
    expect(String(h.cp.mock.calls[0][0])).toContain('ORDER BY ot.created_at')
    expect(h.cp.mock.calls[0][1]).toEqual([TENANT])
    expect(r).toEqual([
      { id: 'o1', name: 'Asha', email: 'a@x.in', phoneLast4: '3210', phoneVerified: true },
      { id: 'o2', name: null, email: 'b@x.in', phoneLast4: '3211', phoneVerified: false },
      { id: 'o3', name: 'C', email: 'c@x.in', phoneLast4: null, phoneVerified: false },
    ])
    expect(JSON.stringify(r)).not.toContain('9876543')
  })
})
