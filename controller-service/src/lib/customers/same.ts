import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { outreachSystemEmail } from '@/lib/auth/system-owners'
import type { CustomerBusiness, CustomerCard, SameGroup, SameReason } from './types'

// A customer is the person who signs in (owners); each of their workspaces is a business with its own name, tax data,
// store, sites, wallet and invoices. "Same customer?" lists customers that look like one person: the same mailbox
// (case, Gmail dots and +tags aside), the same phone (last ten digits, the owner's or a business's) or the same tax
// number (a PAN, also inside a GSTIN, or a tax ID abroad). Merged customers are left out.

const KEYS_SQL = `
  WITH live AS (SELECT id, email, phone FROM owners WHERE merged_into IS NULL AND lower(email) <> lower($1)),
  biz AS (
    SELECT ot.owner_id, k.mobile, upper(btrim(k.gst_number)) AS gst, k.pan
      FROM owner_tenants ot JOIN live l ON l.id = ot.owner_id JOIN tenant_kyc k ON k.tenant_id = ot.tenant_id
  ),
  mail AS (SELECT id, lower(btrim(email)) AS e FROM live),
  keys AS (
    SELECT id AS owner_id, 'mail' AS reason,
           CASE WHEN split_part(e, '@', 2) IN ('gmail.com', 'googlemail.com')
                THEN replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
                ELSE split_part(split_part(e, '@', 1), '+', 1) || '@' || split_part(e, '@', 2) END AS k
      FROM mail WHERE e LIKE '%_@_%'
    UNION SELECT id, 'phone', right(regexp_replace(phone, '\\D', '', 'g'), 10) FROM live WHERE phone IS NOT NULL
    UNION SELECT owner_id, 'phone', right(regexp_replace(mobile, '\\D', '', 'g'), 10) FROM biz WHERE mobile IS NOT NULL
    UNION SELECT owner_id, 'tax', substr(gst, 3, 10) FROM biz WHERE gst ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]'
    UNION SELECT owner_id, 'tax', upper(regexp_replace(pan, '[^A-Za-z0-9]', '', 'g')) FROM biz WHERE pan IS NOT NULL
  )
  SELECT reason, array_agg(DISTINCT owner_id::text) AS owners
    FROM keys WHERE length(k) >= 8
   GROUP BY reason, k HAVING count(DISTINCT owner_id) > 1
   LIMIT 1000`

/** Customers sharing a mailbox, phone or tax number, joined into groups (A~B and B~C make one group). */
export function groupMatches(matches: { reason: SameReason; owners: string[] }[]): { reasons: SameReason[]; ids: string[] }[] {
  const parent = new Map<string, string>()
  const root = (x: string): string => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const m of matches) for (const id of m.owners) if (!parent.has(id)) parent.set(id, id)
  for (const m of matches) for (const id of m.owners.slice(1)) parent.set(root(id), root(m.owners[0]))
  const groups = new Map<string, { reasons: Set<SameReason>; ids: Set<string> }>()
  for (const m of matches) {
    const g = groups.get(root(m.owners[0])) ?? { reasons: new Set(), ids: new Set() }
    g.reasons.add(m.reason)
    for (const id of m.owners) g.ids.add(id)
    groups.set(root(m.owners[0]), g)
  }
  const order: SameReason[] = ['mail', 'phone', 'tax']
  return [...groups.values()].map(g => ({ reasons: order.filter(r => g.reasons.has(r)), ids: [...g.ids].sort() }))
}

const BIZ_SQL = `
  SELECT ot.owner_id::text AS owner_id, t.id::text AS id, t.slug, COALESCE(NULLIF(btrim(k.business_name), ''), t.display_name, t.slug) AS name,
         COALESCE(t.service_types, '{store}') AS services, t.status
    FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
   WHERE ot.owner_id = ANY($1::uuid[])
   ORDER BY t.created_at`

/** Each customer's businesses, by customer id. */
export async function businessesOf(ownerIds: string[]): Promise<Map<string, CustomerBusiness[]>> {
  const out = new Map<string, CustomerBusiness[]>()
  if (!ownerIds.length) return out
  const r = await controlPlanePool().query(BIZ_SQL, [ownerIds])
  for (const b of r.rows as (CustomerBusiness & { owner_id: string })[]) {
    const list = out.get(b.owner_id) ?? []
    list.push({ id: b.id, slug: b.slug, name: b.name, services: b.services, status: b.status })
    out.set(b.owner_id, list)
  }
  return out
}

/** Each owner's businesses other than `tenantId`, for the customer page; owners with none are left out. */
export async function otherBusinessesOf(tenantId: string, ownerIds: string[]): Promise<Record<string, CustomerBusiness[]>> {
  const all = await businessesOf(ownerIds)
  return Object.fromEntries([...all].map(([id, list]) => [id, list.filter(b => b.id !== tenantId)] as const).filter(([, list]) => list.length > 0))
}

/** Customer cards with their businesses, in the order asked. */
export async function customerCards(ids: string[]): Promise<CustomerCard[]> {
  if (!ids.length) return []
  const [owners, biz] = await Promise.all([
    controlPlanePool().query(`SELECT id::text AS id, email, name, phone, created_at FROM owners WHERE id = ANY($1::uuid[])`, [ids]),
    businessesOf(ids),
  ])
  const byId = new Map((owners.rows as { id: string; email: string; name: string | null; phone: string | null; created_at: Date | string }[]).map(o => [o.id, o]))
  return ids.flatMap(id => {
    const o = byId.get(id)
    if (!o) return []
    return [{ id, email: o.email, name: o.name, phone: o.phone, createdAt: new Date(o.created_at).toISOString(), businesses: biz.get(id) ?? [] }]
  })
}

/** Whether the "same customer?" list joins these two customers into one group. */
export async function inOneGroup(a: string, b: string): Promise<boolean> {
  const r = await controlPlanePool().query(KEYS_SQL, [outreachSystemEmail()])
  return groupMatches(r.rows as { reason: SameReason; owners: string[] }[]).some(g => g.ids.includes(a) && g.ids.includes(b))
}

export const SAME_LIMIT = 50

/** The "same customer?" list: newest first, at most SAME_LIMIT groups (total says how many there are). */
export async function sameCustomers(): Promise<{ groups: SameGroup[]; total: number }> {
  const r = await controlPlanePool().query(KEYS_SQL, [outreachSystemEmail()])
  const grouped = groupMatches(r.rows as { reason: SameReason; owners: string[] }[])
  const cards = new Map((await customerCards([...new Set(grouped.flatMap(g => g.ids))])).map(c => [c.id, c]))
  const groups = grouped
    .map(g => ({ reasons: g.reasons, customers: g.ids.flatMap(id => cards.get(id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }))
    .filter(g => g.customers.length > 1)
    .sort((a, b) => newest(b).localeCompare(newest(a)))
  return { groups: groups.slice(0, SAME_LIMIT), total: groups.length }
}

const newest = (g: SameGroup) => g.customers[g.customers.length - 1]?.createdAt ?? ''
