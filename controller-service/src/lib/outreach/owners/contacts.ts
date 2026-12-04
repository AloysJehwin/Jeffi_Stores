import { controlPlanePool, findOwnerByVerifiedPhone, getOwnerById, getTenantOwners } from '@/lib/tenant-registry'
import { outreachPool } from '../db'
import { normalizePhone } from '../phone'
import { PROGRAM_OF } from '../agent/types'
import type { OutreachContact } from '../types'

// The outreach contact of a store owner: one row per phone in the 'owners' program, pointing at the owner (owner_id)
// and the store it is about (tenant_id). The number is the owner's verified phone; nothing else is trusted.

export const OWNER_PROGRAM = PROGRAM_OF.owner

export type OwnerContactRefusal = 'owner_not_found' | 'tenant_not_found' | 'tenant_ambiguous' | 'not_owner_of_tenant' | 'no_verified_phone' | 'invalid_phone' | 'no_owner_for_store'
export type OwnerContactResult = { ok: true; contact: OutreachContact } | { ok: false; reason: OwnerContactRefusal }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export { ownerRefOf } from './ref'

type TenantRef = { id: string; name: string; slug: string }
export type TenantRefResult = { ok: true; tenant: TenantRef } | { ok: false; reason: 'tenant_not_found' | 'tenant_ambiguous' }

const squash = (v: string) => v.trim().replace(/\s+/g, ' ')
const toTenant = (t: { id: string; slug: string; display_name: string }): TenantRef => ({ id: t.id, slug: t.slug, name: t.display_name })

/** A store by id, slug or display name (slug wins; a name shared by several stores is ambiguous). */
export async function resolveTenantRef(ref: string): Promise<TenantRefResult> {
  const v = ref.trim()
  if (!v) return { ok: false, reason: 'tenant_not_found' }
  const pool = controlPlanePool()
  if (UUID.test(v)) {
    const r = await pool.query(`SELECT id, slug, display_name FROM tenants WHERE id = $1`, [v])
    return r.rows[0] ? { ok: true, tenant: toTenant(r.rows[0]) } : { ok: false, reason: 'tenant_not_found' }
  }
  const bySlug = await pool.query(`SELECT id, slug, display_name FROM tenants WHERE lower(slug) = lower($1)`, [v])
  if (bySlug.rows[0]) return { ok: true, tenant: toTenant(bySlug.rows[0]) }
  const byName = await pool.query(
    `SELECT id, slug, display_name FROM tenants WHERE lower(regexp_replace(trim(display_name), '\\s+', ' ', 'g')) = lower($1) LIMIT 2`,
    [squash(v)]
  )
  if (byName.rows.length > 1) return { ok: false, reason: 'tenant_ambiguous' }
  return byName.rows[0] ? { ok: true, tenant: toTenant(byName.rows[0]) } : { ok: false, reason: 'tenant_not_found' }
}

/** A store by id or slug, or by an unambiguous display name. */
export async function findTenant(idOrSlug: string): Promise<{ id: string; name: string; slug: string } | null> {
  const r = await resolveTenantRef(idOrSlug)
  return r.ok ? r.tenant : null
}

/** The store's owners, first-linked first (the default owner). Phones are masked to the last 4 digits. */
export async function listStoreOwners(tenantId: string): Promise<{ id: string; name: string | null; email: string; phoneLast4: string | null; phoneVerified: boolean }[]> {
  const r = await controlPlanePool().query(
    `SELECT o.id, o.name, o.email, o.phone, o.phone_verified_at
       FROM owner_tenants ot JOIN owners o ON o.id = ot.owner_id
      WHERE ot.tenant_id = $1
      ORDER BY ot.created_at`,
    [tenantId]
  )
  return r.rows.map((o: { id: string; name: string | null; email: string; phone: string | null; phone_verified_at: unknown }) => {
    const digits = (o.phone ?? '').replace(/\D/g, '')
    return { id: o.id, name: o.name ?? null, email: o.email, phoneLast4: digits ? digits.slice(-4) : null, phoneVerified: !!digits && !!o.phone_verified_at }
  })
}

/** Makes or refreshes the owner contact for (owner, store). Consent comes from the owner's verified account phone. */
export async function upsertOwnerContact(input: { ownerId: string; tenantId: string }): Promise<OwnerContactResult> {
  const owner = await getOwnerById(input.ownerId)
  if (!owner) return { ok: false, reason: 'owner_not_found' }
  const tenant = await findTenant(input.tenantId)
  if (!tenant) return { ok: false, reason: 'tenant_not_found' }
  const link = await controlPlanePool().query(`SELECT 1 FROM owner_tenants WHERE owner_id = $1 AND tenant_id = $2 LIMIT 1`, [owner.id, tenant.id])
  if (!link.rows[0]) return { ok: false, reason: 'not_owner_of_tenant' }
  if (!owner.phone || !owner.phone_verified_at) return { ok: false, reason: 'no_verified_phone' }
  const phone = normalizePhone(owner.phone)
  if (!phone) return { ok: false, reason: 'invalid_phone' }
  const verifiedAt = new Date(owner.phone_verified_at)
  const evidence = { source: 'owner_account_phone', verifiedAt: verifiedAt.toISOString() }
  const r = await outreachPool().query(
    `INSERT INTO outreach_contacts (program, phone, business_name, kind, owner_name, source, status, tenant_id, owner_id, consent_whatsapp_at, consent_evidence)
     VALUES ($1, $2, $3, 'owner', $4, 'owner_account', 'new', $5, $6, $7, $8)
     ON CONFLICT (program, phone) DO UPDATE SET
       business_name = EXCLUDED.business_name,
       owner_name = COALESCE(EXCLUDED.owner_name, outreach_contacts.owner_name),
       tenant_id = EXCLUDED.tenant_id,
       owner_id = EXCLUDED.owner_id,
       consent_whatsapp_at = COALESCE(outreach_contacts.consent_whatsapp_at, EXCLUDED.consent_whatsapp_at),
       consent_evidence = COALESCE(outreach_contacts.consent_evidence, EXCLUDED.consent_evidence),
       updated_at = now()
     RETURNING *`,
    [OWNER_PROGRAM, phone, tenant.name, owner.name?.trim() || null, tenant.id, owner.id, verifiedAt, JSON.stringify(evidence)]
  )
  return { ok: true, contact: r.rows[0] }
}

export interface OwnerRowInput {
  /** Store name, slug or id. */
  tenant?: unknown
  /** Owner email or phone; omitted, the store's first owner. */
  owner?: unknown
  /** A row's `phone` also names the owner when `owner` is absent. */
  phone?: unknown
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/** Resolves an execution or list row (tenant + owner) to an owner contact. */
export async function resolveOwnerContact(row: OwnerRowInput): Promise<OwnerContactResult> {
  const ref = text(row.tenant) ? await resolveTenantRef(text(row.tenant)) : null
  if (!ref) return { ok: false, reason: 'tenant_not_found' }
  if (!ref.ok) return { ok: false, reason: ref.reason }
  const tenant = ref.tenant
  const who = text(row.owner) || text(row.phone)
  let ownerId: string | null = null
  if (who.includes('@')) {
    const r = await controlPlanePool().query(`SELECT id FROM owners WHERE lower(email) = lower($1) LIMIT 1`, [who])
    ownerId = r.rows[0]?.id ?? null
  } else if (who) {
    ownerId = (await findOwnerByVerifiedPhone(who))?.id ?? null
  } else {
    ownerId = (await getTenantOwners(tenant.id).catch(() => []))[0]?.id ?? null
    if (!ownerId) return { ok: false, reason: 'no_owner_for_store' }
  }
  if (!ownerId) return { ok: false, reason: 'owner_not_found' }
  return upsertOwnerContact({ ownerId, tenantId: tenant.id })
}

export const OWNER_REFUSAL_TEXT: Record<OwnerContactRefusal, string> = {
  owner_not_found: 'No owner matches that email or phone',
  tenant_not_found: 'No store matches that name, slug or id',
  tenant_ambiguous: 'More than one store has that name; pick it from the list or give its id',
  not_owner_of_tenant: 'That owner does not own that store',
  no_verified_phone: 'The owner has no verified phone number',
  invalid_phone: "The owner's phone is not an Indian mobile number",
  no_owner_for_store: 'The store has no owner',
}
