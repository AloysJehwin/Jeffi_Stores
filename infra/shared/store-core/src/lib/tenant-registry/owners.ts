import { countryInfo } from '@jeffi/i18n'
import { isIndiaStore, regionMaskedScopes } from '../region/country-policy'
import { INDIA_REGION, type StoreRegion } from '../region/store-region'
import { controlPlanePool } from './shared'
import type { TenantRow } from './tenants'

export interface Owner {
  id: string
  email: string
  name: string | null
  created_at: string
  phone?: string | null
  phone_verified_at?: string | null
  email_verified_at?: string | null
}

const OWNER_COLS = 'id, email, name, created_at, phone, phone_verified_at, email_verified_at'

type OwnerRow = Owner & { merged_into?: string | null }

/**
 * A customer merged in the controller (CS/lib/customers/merge.ts) keeps its row, pointing at the one it joined: its
 * mail and phone sign in as that one. Follows a few hops; the row itself when it was never merged.
 */
async function joined(row: OwnerRow | undefined): Promise<Owner | null> {
  let o = row ?? null
  for (let hop = 0; o?.merged_into && hop < 4; hop++) {
    const next = (await controlPlanePool().query(`SELECT ${OWNER_COLS}, merged_into FROM owners WHERE id=$1`, [o.merged_into])).rows[0] as OwnerRow | undefined
    if (!next) break
    o = next
  }
  if (!o) return null
  const owner: OwnerRow = { ...o }
  delete owner.merged_into
  return owner
}

/** An Indian mobile as E.164 (+91XXXXXXXXXX) plus its 10 digits (the form the phone-OTP keys use); null when it isn't one. */
export function normalizeOwnerPhone(raw: string | null | undefined): { e164: string; local: string } | null {
  const digits = String(raw ?? '').replace(/\D/g, '')
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits
  return /^[6-9]\d{9}$/.test(local) ? { e164: `+91${local}`, local } : null
}

/**
 * An owner's phone in any country as E.164 (a store outside India gives one at onboarding). India's mobile rule applies
 * to India's code and to a number without one; any other is "+" and 8 to 15 digits. Null when it is neither.
 */
export function ownerPhoneE164(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim()
  const digits = s.replace(/\D/g, '')
  const india = countryInfo(INDIA_REGION.country)?.callingCode ?? ''
  if (!s.startsWith('+') || digits.startsWith(india)) return normalizeOwnerPhone(s)?.e164 ?? null
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
}

/** Upsert an owner by email (used by OTP/Google owner auth — verification already done). */
export async function findOrCreateOwner(email: string, name: string | null): Promise<Owner> {
  const pool = controlPlanePool()
  // Case-insensitive: an older mixed-case row is the same person; owners_email_key is case-sensitive and would allow a second.
  // A row still in use wins over one merged into another.
  const existing = await pool.query(
    `SELECT ${OWNER_COLS}, merged_into FROM owners WHERE lower(email)=lower($1) ORDER BY (merged_into IS NULL) DESC, (email=$1) DESC LIMIT 1`,
    [email]
  )
  const found = await joined(existing.rows[0])
  if (found) {
    if (name && !found.name) {
      await pool.query(`UPDATE owners SET name=$1, updated_at=now() WHERE id=$2`, [name, found.id])
      found.name = name
    }
    return found
  }
  const res = await pool.query(
    `INSERT INTO owners (email, name) VALUES ($1, $2) RETURNING ${OWNER_COLS}`,
    [email, name]
  )
  return res.rows[0] as Owner
}

/** Set the owner's name from what they entered at onboarding. Sign-in only fills a blank name,
 * so this value is not overwritten by a later login. */
export async function updateOwnerName(ownerId: string, name: string): Promise<void> {
  await controlPlanePool().query(`UPDATE owners SET name=$1, updated_at=now() WHERE id=$2`, [name, ownerId])
}

export async function getOwnerById(id: string): Promise<Owner | null> {
  const pool = controlPlanePool()
  const res = await pool.query(`SELECT ${OWNER_COLS}, merged_into FROM owners WHERE id=$1`, [id])
  return joined(res.rows[0])
}

/** The owner whose verified phone this is (E.164), or null. */
export async function findOwnerByVerifiedPhone(phone: string): Promise<Owner | null> {
  const p = normalizeOwnerPhone(phone)?.e164
  if (!p) return null
  const res = await controlPlanePool().query(
    `SELECT ${OWNER_COLS}, merged_into FROM owners WHERE phone=$1 AND phone_verified_at IS NOT NULL`,
    [p]
  )
  return joined(res.rows[0])
}

export type SetOwnerPhoneResult = { ok: true } | { ok: false; reason: 'invalid' | 'taken' | 'has_verified' }

/**
 * Save an owner's phone. Verified: refused when another owner holds it verified; it takes the number from an
 * owner who only has it unverified. Unverified (an import, a call): never replaces the owner's verified phone and
 * never takes a number another owner holds.
 */
export async function setOwnerPhone(ownerId: string, phone: string, opts: { verified: boolean }): Promise<SetOwnerPhoneResult> {
  const p = normalizeOwnerPhone(phone)?.e164
  if (!p) return { ok: false, reason: 'invalid' }
  const pool = controlPlanePool()
  const holder = await pool.query(`SELECT id, phone_verified_at FROM owners WHERE phone=$1`, [p])
  const h = holder.rows[0]
  if (h && h.id !== ownerId && (h.phone_verified_at || !opts.verified)) return { ok: false, reason: 'taken' }
  if (!opts.verified) {
    const own = await pool.query(`SELECT phone, phone_verified_at FROM owners WHERE id=$1`, [ownerId])
    if (own.rows[0]?.phone_verified_at && own.rows[0].phone !== p) return { ok: false, reason: 'has_verified' }
    if (own.rows[0]?.phone_verified_at) return { ok: true }
  }
  try {
    if (h && h.id !== ownerId) await pool.query(`UPDATE owners SET phone=NULL, updated_at=now() WHERE id=$1`, [h.id])
    await pool.query(
      `UPDATE owners SET phone=$2, phone_verified_at=${opts.verified ? 'now()' : 'NULL'}, updated_at=now() WHERE id=$1`,
      [ownerId, p]
    )
  } catch (e: any) {
    if (e?.code === '23505') return { ok: false, reason: 'taken' }
    throw e
  }
  return { ok: true }
}

/** The owner's sign-in email has been proven (OTP or Google). */
export async function markEmailVerified(ownerId: string): Promise<void> {
  await controlPlanePool().query(
    `UPDATE owners SET email_verified_at=now(), updated_at=now() WHERE id=$1 AND email_verified_at IS NULL`,
    [ownerId]
  )
}

/**
 * Resolve an owner from what a server job knows (Outreach): by email, then by verified phone. Creates only when an
 * email is given (email_verified_at stays null). A phone is recorded unverified, never taking one verified elsewhere.
 * Null when there is neither a match nor an email to create from.
 */
export async function findOrCreateOwnerByContact(c: {
  email?: string | null
  phone?: string | null
  name?: string | null
}): Promise<{ owner: Owner; created: boolean; phoneRecorded: boolean } | null> {
  const pool = controlPlanePool()
  const email = c.email?.trim().toLowerCase() || null
  const name = c.name?.trim() || null
  let owner: Owner | null = null
  let created = false
  if (email) {
    const r = await pool.query(`SELECT ${OWNER_COLS}, merged_into FROM owners WHERE lower(email)=$1 ORDER BY (merged_into IS NULL) DESC LIMIT 1`, [email])
    owner = await joined(r.rows[0])
  }
  if (!owner && c.phone) owner = await findOwnerByVerifiedPhone(c.phone)
  if (!owner && email) {
    owner = await findOrCreateOwner(email, name)
    created = true
  }
  if (!owner) return null
  if (name && !owner.name) {
    await pool.query(`UPDATE owners SET name=$1, updated_at=now() WHERE id=$2`, [name, owner.id])
    owner.name = name
  }
  let phoneRecorded = false
  if (c.phone && !(owner.phone && owner.phone_verified_at)) {
    phoneRecorded = (await setOwnerPhone(owner.id, c.phone, { verified: false })).ok
  }
  return { owner, created, phoneRecorded }
}

/** Tenants owned by an owner. */
export async function getOwnerTenants(ownerId: string): Promise<TenantRow[]> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT t.id, t.slug, t.kind, (SELECT string_agg(cd.domain, ', ' ORDER BY cd.created_at) FROM tenant_custom_domains cd WHERE cd.tenant_id = t.id AND cd.status = 'verified' AND cd.showcase_site_id IS NULL AND NOT (cd.order_id IS NOT NULL AND cd.domain ~ '^(www|admin|invoice|quotation|purchaseorder|forms|business|vault)\\.')) AS custom_domain, t.display_name, t.status, t.daily_payout, t.own_delhivery, t.own_shiprocket, t.own_razorpay, t.upi_mode, t.service_types, t.store_request, t.created_at,
            t.billing_interval, t.payment_required, t.closes_at, t.razorpay_subscription_id, t.razorpay_checkout_url, t.subscription_status,
            t.razorpay_linked_account_id, t.noreply_email, t.campaign_email,
            pp.slug AS pending_plan, t.pending_billing_interval,
            p.slug AS plan, p.monthly_price_inr, COALESCE(p.max_custom_domains, 0) AS max_custom_domains,
            i.rds_endpoint, i.s3_bucket, i.ec2_target, i.region
     FROM owner_tenants ot
     JOIN tenants t ON t.id = ot.tenant_id
     LEFT JOIN plans p ON p.id = t.plan_id
     LEFT JOIN plans pp ON pp.id = t.pending_plan_id
     LEFT JOIN tenant_infra i ON i.tenant_id = t.id
     WHERE ot.owner_id = $1 ORDER BY t.created_at DESC`,
    [ownerId]
  )
  return res.rows as TenantRow[]
}

export interface TenantOwner extends Owner {
  role: string
  linked_at: string
}

/** Owners of a tenant — the reverse of getOwnerTenants, for the admin object page. */
export async function getTenantOwners(tenantId: string): Promise<TenantOwner[]> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT o.id, o.email, o.name, o.created_at, ot.role, ot.created_at AS linked_at
     FROM owner_tenants ot
     JOIN owners o ON o.id = ot.owner_id
     WHERE ot.tenant_id = $1
     ORDER BY ot.created_at`,
    [tenantId]
  )
  return res.rows as TenantOwner[]
}

/** Link an owner to a tenant they created. */
export async function linkOwnerTenant(ownerId: string, tenantId: string): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)
     ON CONFLICT (owner_id, tenant_id) DO NOTHING`,
    [ownerId, tenantId]
  )
}

// ── Bank accounts (payout verification) ──────────────────────────────────────

export interface BankAccount {
  id: string
  owner_id: string
  verification_status: string
  account_number: string | null
  ifsc: string | null
  holder_name: string | null
  upi_id: string | null
  verified_name: string | null
}

/** Upsert + record a verified/failed bank account for an owner. */
export async function saveBankVerification(args: {
  ownerId: string
  accountNumber?: string | null
  ifsc?: string | null
  holderName?: string | null
  upiId?: string | null
  status: 'pending' | 'initiated' | 'verified' | 'unverified' | 'failed'
  ref?: string | null
  verifiedName?: string | null
}): Promise<BankAccount> {
  const pool = controlPlanePool()
  // Upsert: one active bank record per owner (no tenant_id yet during onboarding).
  const res = await pool.query(
    `INSERT INTO tenant_bank_accounts
       (owner_id, account_number, ifsc, holder_name, upi_id, verification_status, verification_ref, verified_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (owner_id) DO UPDATE SET
       account_number=EXCLUDED.account_number, ifsc=EXCLUDED.ifsc,
       holder_name=EXCLUDED.holder_name, upi_id=EXCLUDED.upi_id,
       verification_status=EXCLUDED.verification_status,
       verification_ref=COALESCE(EXCLUDED.verification_ref, tenant_bank_accounts.verification_ref),
       verified_name=COALESCE(EXCLUDED.verified_name, tenant_bank_accounts.verified_name),
       updated_at=now()
     RETURNING id, owner_id, verification_status, account_number, ifsc, holder_name, upi_id, verified_name`,
    [
      args.ownerId,
      args.accountNumber || null,
      args.ifsc || null,
      args.holderName || null,
      args.upiId || null,
      args.status,
      args.ref || null,
      args.verifiedName || null,
    ]
  )
  return res.rows[0] as BankAccount
}

/** The owner's current bank account (for gating go-live). */
/**
 * The owner's bank alongside the linked account of whichever store it settles to. Used by the
 * dashboard to show verification state, and by a re-verify to know which Route account to push
 * the corrected details at — Razorpay refuses a second linked account on the same email, so a
 * correction must update the existing one rather than create another.
 */
export async function getOwnerBankWithRoute(ownerId: string): Promise<{
  accountNumber: string | null
  ifsc: string | null
  holderName: string | null
  verifiedName: string | null
  verificationStatus: string | null
  verificationRef: string | null
  linkedAccountId: string | null
  tenantSlug: string | null
  upiId: string | null
} | null> {
  const pool = controlPlanePool()
  const r = await pool.query(
    `SELECT b.account_number, b.ifsc, b.holder_name, b.verified_name, b.upi_id,
            b.verification_status, b.verification_ref,
            COALESCE(b.linked_account_id, t.razorpay_linked_account_id) AS linked_account_id,
            t.slug AS tenant_slug
       FROM tenant_bank_accounts b
       LEFT JOIN owner_tenants ot ON ot.owner_id = b.owner_id
       LEFT JOIN tenants t ON t.id = ot.tenant_id AND t.status = 'active'
      WHERE b.owner_id = $1
      ORDER BY b.created_at DESC LIMIT 1`,
    [ownerId]
  )
  const row = r.rows[0]
  if (!row) return null
  return {
    accountNumber: row.account_number ?? null,
    ifsc: row.ifsc ?? null,
    holderName: row.holder_name ?? null,
    verifiedName: row.verified_name ?? null,
    verificationStatus: row.verification_status ?? null,
    verificationRef: row.verification_ref ?? null,
    linkedAccountId: row.linked_account_id ?? null,
    tenantSlug: row.tenant_slug ?? null,
    upiId: row.upi_id ?? null,
  }
}

/** Change only the UPI ID on the owner's bank row (payouts page); null clears it. False when there is no row yet. */
export async function setOwnerUpiId(ownerId: string, upiId: string | null): Promise<boolean> {
  const r = await controlPlanePool().query(
    `UPDATE tenant_bank_accounts SET upi_id=$2, updated_at=now() WHERE owner_id=$1`,
    [ownerId, upiId]
  )
  return (r.rowCount ?? 0) > 0
}

/** Set the UPI ID on the bank row getTenantUpiId reads; null clears it. False when the store has no bank row yet. */
export async function setTenantUpiId(tenantId: string, upiId: string | null): Promise<boolean> {
  const r = await controlPlanePool().query(
    `UPDATE tenant_bank_accounts SET upi_id = $2, updated_at = now()
      WHERE id = (SELECT b.id FROM tenant_bank_accounts b
                   WHERE b.tenant_id = $1 OR b.owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id = $1)
                   ORDER BY (b.tenant_id = $1) DESC NULLS LAST, b.created_at DESC LIMIT 1)`,
    [tenantId, upiId]
  )
  return (r.rowCount ?? 0) > 0
}

/** The UPI ID customers of a store pay (UPG): its own bank row, else its owner's. */
export async function getTenantUpiId(tenantId: string): Promise<string | null> {
  const r = await controlPlanePool().query(
    `SELECT b.upi_id FROM tenant_bank_accounts b
      WHERE b.tenant_id = $1 OR b.owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id = $1)
      ORDER BY (b.tenant_id = $1) DESC NULLS LAST, b.created_at DESC LIMIT 1`,
    [tenantId]
  )
  return r.rows[0]?.upi_id ?? null
}

export async function getOwnerBankAccount(ownerId: string): Promise<BankAccount | null> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT id, owner_id, verification_status, account_number, ifsc, holder_name, upi_id, verified_name
     FROM tenant_bank_accounts WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 1`,
    [ownerId]
  )
  return (res.rows[0] as BankAccount) || null
}

/**
 * The payout account for a store: a row tied to this store (an owner with several stores can have one per store),
 * else its owner's account. Onboarding saves the account by owner only, so most stores have no tenant row.
 */
export async function getTenantBankAccount(tenantId: string): Promise<BankAccount | null> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT id, owner_id, verification_status, account_number, ifsc, holder_name, upi_id, verified_name
     FROM tenant_bank_accounts
     WHERE tenant_id=$1 OR (tenant_id IS NULL AND owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id=$1))
     ORDER BY (tenant_id IS NOT NULL) DESC, created_at DESC LIMIT 1`,
    [tenantId]
  )
  return (res.rows[0] as BankAccount) || null
}

/**
 * Whether the owner has bank details we can settle to.
 *
 * 'verified' is from an earlier penny-drop check; 'unverified' means the details are well-formed,
 * the normal case now. Both pass: Razorpay validates the account for real when the Route linked
 * account is configured. 'pending' and 'failed' do not pass.
 */
// A store outside India doesn't need one: payouts there are manual (onboard/submit/_abroad.ts).
export async function hasVerifiedBank(ownerId: string): Promise<boolean> {
  const status = (await getOwnerBankAccount(ownerId))?.verification_status
  return status === 'verified' || status === 'unverified'
}

// ── Plan comparison (data-driven from plan_features) ─────────────────────────

// Human-readable comparison rows: each maps to a representative scope key. A plan
// "has" the feature if its plan_features includes that key (checked live).
// `indiaOnly`: no store abroad has it, though its scope isn't one regionMaskedScopes hides.
export const COMPARISON_ROWS: { group: string; label: string; scopeKey: string | null; indiaOnly?: true }[] = [
  { group: 'Storefront', label: 'Full storefront (catalogue, cart, checkout)', scopeKey: null }, // null = all plans
  { group: 'Storefront', label: 'Wishlist & product compare', scopeKey: null },
  { group: 'Storefront', label: 'Cash on delivery', scopeKey: null, indiaOnly: true },
  { group: 'Storefront', label: 'Site builder & store controls', scopeKey: null },
  { group: 'Catalogue', label: 'Products & categories', scopeKey: 'products:read' },
  { group: 'Catalogue', label: 'Brands', scopeKey: 'brands:read' },
  { group: 'Catalogue', label: 'AI catalogue enrichment', scopeKey: 'catalog_enrichment:read' },
  { group: 'Catalogue', label: 'Google/Amazon channel sync', scopeKey: 'merchant_sync:read' },
  { group: 'Catalogue', label: 'Selling on Amazon, Flipkart, Myntra, AJIO, JioMart & eBay', scopeKey: 'amazon:read' },
  { group: 'Catalogue', label: 'Marketplace field maps & brand approvals', scopeKey: 'amazon:read' },
  { group: 'Catalogue', label: 'Barcodes & GTIN sync from Amazon', scopeKey: 'amazon:read' },
  { group: 'Catalogue', label: 'Media drive', scopeKey: 'drive:read' },
  { group: 'Sales', label: 'Orders & fulfilment', scopeKey: 'orders:read' },
  { group: 'Sales', label: 'Invoices & cash sale', scopeKey: 'invoices:read' },
  { group: 'Sales', label: 'Quotations', scopeKey: 'quotations:read' },
  { group: 'Sales', label: 'Subscriptions', scopeKey: 'subscriptions:read' },
  { group: 'Sales', label: 'Returns & replacements', scopeKey: 'returns:read' },
  { group: 'Sales', label: 'CRM & tasks', scopeKey: 'crm:read' },
  { group: 'Fulfilment', label: 'Packing slips & labels', scopeKey: 'packing_slips:read' },
  { group: 'Fulfilment', label: 'Packing station & package catalogue', scopeKey: 'packing:read' },
  { group: 'Fulfilment', label: 'Delhivery pickup scheduling', scopeKey: 'delhivery:read', indiaOnly: true },
  { group: 'Fulfilment', label: 'Shiprocket as a second carrier', scopeKey: 'delhivery:read', indiaOnly: true },
  { group: 'Fulfilment', label: 'QuickScan', scopeKey: 'quick_scan:read' },
  { group: 'Inventory', label: 'Inventory & purchase orders', scopeKey: 'inventory:read' },
  { group: 'Inventory', label: 'Warehouse shelving', scopeKey: 'shelving:read' },
  { group: 'Inventory', label: 'Multiple warehouses & order routing', scopeKey: 'warehouses:read' },
  { group: 'Finance', label: 'GST compliance & filing', scopeKey: 'gst:read' },
  { group: 'Finance', label: 'Financial reports & payouts', scopeKey: 'financial:read' },
  { group: 'Marketing', label: 'Coupons & offers', scopeKey: 'coupons:read' },
  { group: 'Marketing', label: 'Product reviews', scopeKey: 'reviews:read' },
  { group: 'Marketing', label: 'Email mailer & campaigns', scopeKey: 'mailer:read' },
  { group: 'Marketing', label: 'WhatsApp & support inbox', scopeKey: 'whatsapp:read', indiaOnly: true },
  { group: 'Marketing', label: 'Message templates', scopeKey: 'templates:read' },
  { group: 'Marketing', label: 'Review forms', scopeKey: 'review_forms:read' },
  { group: 'Marketing', label: 'Traffic analytics', scopeKey: 'traffic:read' },
  { group: 'Marketing', label: 'Google Ads reporting', scopeKey: 'google_ads:read' },
  { group: 'Marketing', label: 'Google Ads campaign management', scopeKey: 'google_ads_campaigns:write' },
  { group: 'Marketing', label: 'Meta Ads', scopeKey: 'meta_ads:read' },
  { group: 'Marketing', label: 'Meta Ads campaign management', scopeKey: 'meta_ads_campaigns:write' },
  { group: 'Marketing', label: 'Marketplace ads', scopeKey: 'amazon_ads:read' },
  { group: 'AI & B2B', label: 'AI assistant on Home: ask, and it does the work', scopeKey: 'agent:read' },
  { group: 'AI & B2B', label: 'B2B partner portal & RFQs', scopeKey: 'business_customers:read' },
  { group: 'Platform', label: 'Home with the day’s alerts, figures & shortcuts', scopeKey: null },
  { group: 'Platform', label: 'Activity log', scopeKey: 'audit:read' },
  { group: 'Platform', label: 'API access for your tools', scopeKey: 'service_accounts:read' },
  { group: 'Platform', label: 'Team hub: chat, shared records & meetings', scopeKey: 'team_hub:read' },
]

/** The rows a store of this country can get at all: every one in India. */
export function comparisonRowsFor(region: Pick<StoreRegion, 'country'>): typeof COMPARISON_ROWS {
  if (isIndiaStore(region)) return COMPARISON_ROWS
  const masked = regionMaskedScopes(region)
  return COMPARISON_ROWS.filter(r => !r.indiaOnly && !(r.scopeKey && masked.has(r.scopeKey)))
}

/** Which scope keys each plan has (for the comparison table). */
export async function planFeatureMatrix(): Promise<Record<string, Set<string>>> {
  const pool = controlPlanePool()
  const res = await pool.query(`SELECT p.slug, pf.scope_key FROM plan_features pf JOIN plans p ON p.id = pf.plan_id`)
  const matrix: Record<string, Set<string>> = {}
  for (const r of res.rows) {
    ;(matrix[r.slug] ||= new Set()).add(r.scope_key)
  }
  return matrix
}

// ── Onboarding drafts ─────────────────────────────────────────────────────────
