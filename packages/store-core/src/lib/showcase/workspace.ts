import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { createTenant, slugFromName } from '@/lib/tenant-registry/tenants'
import { linkOwnerTenant } from '@/lib/tenant-registry/owners'
import type { ShowcaseSite } from './types'

/**
 * The owner's active workspace of the business named `name`: its KYC legal or trade name, or its display name (case
 * and outer spaces aside). Each business has its own name, tax details, wallet and invoices. Null when none is.
 */
export async function businessWorkspace(ownerId: string, name: string | null | undefined): Promise<string | null> {
  const want = (name ?? '').trim().toLowerCase()
  if (!want) return null
  const r = await controlPlanePool().query<{ id: string }>(
    `SELECT t.id FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
      WHERE ot.owner_id = $1 AND t.status = 'active'
        AND $2 IN (lower(btrim(k.business_name)), lower(btrim(k.trade_name)), lower(btrim(t.display_name)))
      ORDER BY t.created_at DESC LIMIT 1`,
    [ownerId, want]
  )
  return r.rows[0]?.id ?? null
}

/**
 * The workspace a published Showcase is billed to and managed from (the console and the wallet need one): the owner's
 * active workspace of the same business (businessWorkspace), else a new Showcase-only one on the free `services` plan,
 * as a Messaging/Documents signup gets (active at once, the welcome wallet credit, no store), named after the
 * business. A site that has one keeps it. Null when none could be made.
 */
export async function ensureShowcaseWorkspace(site: Pick<ShowcaseSite, 'id' | 'ownerId' | 'slug' | 'tenantId' | 'business'>): Promise<string | null> {
  if (site.tenantId) return site.tenantId
  let tenantId = await businessWorkspace(site.ownerId, site.business.name)
  if (!tenantId) {
    const name = site.business.name?.trim() || site.slug
    const rand = () => Math.random().toString(36).slice(2, 8)
    // From the business name, never the site address: a browser can autofill a street address into that field.
    // A store slug may not start with site- nor clash with another workspace.
    const base = slugFromName(site.business.name ?? '')
    for (const slug of [...(base ? [base, `${base}-${rand()}`] : []), `showcase-${rand()}`]) {
      const r = await createTenant({ slug, displayName: name, planSlug: 'services', status: 'active', serviceTypes: ['showcase'] })
      if (!r.ok) continue
      tenantId = r.tenantId
      await linkOwnerTenant(site.ownerId, tenantId)
      break
    }
  }
  if (!tenantId) return null
  const pool = controlPlanePool()
  await pool.query(`UPDATE showcase_sites SET tenant_id = $2, updated_at = now() WHERE id = $1 AND tenant_id IS NULL`, [site.id, tenantId])
  await pool.query(
    `UPDATE tenants SET service_types = (SELECT array_agg(DISTINCT x) FROM unnest(service_types || '{showcase}'::text[]) x), updated_at = now()
      WHERE id = $1 AND NOT ('showcase' = ANY(service_types))`,
    [tenantId]
  )
  return tenantId
}
