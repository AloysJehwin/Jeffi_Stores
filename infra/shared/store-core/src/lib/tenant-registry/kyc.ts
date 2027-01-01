import { controlPlanePool } from './shared'

export interface OnboardingDraft {
  id: string
  owner_id: string
  current_step: number
  data: Record<string, any>
  status: string
  updated_at: string
}

export async function saveDraft(ownerId: string, step: number, data: Record<string, any>): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `INSERT INTO onboarding_drafts (owner_id, current_step, data)
     VALUES ($1, $2, $3)
     ON CONFLICT (owner_id) DO UPDATE
       SET current_step = $2, data = $3, updated_at = now()
     WHERE onboarding_drafts.status = 'draft'`,
    [ownerId, step, JSON.stringify(data)]
  )
}

export async function getDraft(ownerId: string): Promise<OnboardingDraft | null> {
  const pool = controlPlanePool()
  const r = await pool.query(`SELECT * FROM onboarding_drafts WHERE owner_id=$1`, [ownerId])
  return r.rows[0] ?? null
}

export async function reopenDraft(ownerId: string): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(`UPDATE onboarding_drafts SET status='draft', updated_at=now() WHERE owner_id=$1`, [ownerId])
}

/**
 * A new application after a submitted one whose store is gone: editable again from the first step, holding only what
 * carries over. saveDraft leaves a submitted draft alone, and the KYB checks and submit read the draft.
 */
export async function restartDraft(ownerId: string, data: Record<string, any>): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `UPDATE onboarding_drafts SET status='draft', current_step=0, data=$2, updated_at=now() WHERE owner_id=$1 AND status='submitted'`,
    [ownerId, JSON.stringify(data)]
  )
}

export async function markDraftSubmitted(ownerId: string): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(`UPDATE onboarding_drafts SET status='submitted', updated_at=now() WHERE owner_id=$1`, [ownerId])
}

// ── Tenant KYC ────────────────────────────────────────────────────────────────

/** The onboarding pickup warehouse (Delhivery origin), kept per tenant. */
export interface TenantWarehouse {
  originPincode?: string
  pickupLocation?: string
  sellerName?: string
  sellerAddress?: string
  sellerPhone?: string
}

/** What the onboarding Store step said the store's site shows; seeded into its site_settings at provisioning. */
export interface StoreProfile {
  tagline?: string
  about?: string
  phone?: string
  /** Digits with the country code. */
  whatsapp?: string
  email?: string
  address?: string
  city?: string
  state?: string
  pincode?: string
  /** Network → absolute https profile URL. */
  socials?: Record<string, string>
}

export interface TenantKyc {
  id: string
  tenant_id: string
  owner_id: string
  gst_number: string | null
  gst_cert_s3_key: string | null
  pan: string | null
  business_name: string | null
  business_type: string | null
  business_address: string | null
  /** The address in parts, since the KYB questions; business_address joins them. */
  address_line?: string | null
  address_city?: string | null
  product_categories: string | null
  mobile: string | null
  logo_s3_key: string | null
  seal_s3_key: string | null
  warehouse: TenantWarehouse | null
  store_profile: StoreProfile | null
  legals_accepted_version: string | null
  legals_accepted_at: string | null
  status: string
  reviewer_note: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

export async function saveKyc(
  tenantId: string,
  ownerId: string,
  kyc: {
    gst_number?: string | null
    gst_cert_s3_key?: string | null
    pan?: string | null
    business_name?: string | null
    business_type?: string | null
    business_address?: string | null
    product_categories?: string | null
    mobile?: string | null
    logo_s3_key?: string | null
    seal_s3_key?: string | null
    warehouse?: TenantWarehouse | null
    store_profile?: StoreProfile | null
    legals_accepted?: boolean
    /** Re-submission on an existing tenant: back to the review queue. */
    review_again?: boolean
  }
): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `INSERT INTO tenant_kyc (tenant_id, owner_id, gst_number, gst_cert_s3_key, pan, business_name, business_type, business_address, product_categories, mobile, logo_s3_key, seal_s3_key, legals_accepted_version, legals_accepted_at, warehouse, store_profile)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$16,$17)
     ON CONFLICT (tenant_id) DO UPDATE SET
       store_profile=COALESCE(EXCLUDED.store_profile, tenant_kyc.store_profile),
       gst_number=EXCLUDED.gst_number, gst_cert_s3_key=COALESCE(EXCLUDED.gst_cert_s3_key, tenant_kyc.gst_cert_s3_key),
       pan=EXCLUDED.pan, business_name=EXCLUDED.business_name, business_type=EXCLUDED.business_type,
       business_address=EXCLUDED.business_address, product_categories=EXCLUDED.product_categories,
       mobile=COALESCE(EXCLUDED.mobile, tenant_kyc.mobile),
       logo_s3_key=COALESCE(EXCLUDED.logo_s3_key, tenant_kyc.logo_s3_key),
       seal_s3_key=COALESCE(EXCLUDED.seal_s3_key, tenant_kyc.seal_s3_key),
       warehouse=COALESCE(EXCLUDED.warehouse, tenant_kyc.warehouse),
       legals_accepted_version=COALESCE(EXCLUDED.legals_accepted_version, tenant_kyc.legals_accepted_version),
       legals_accepted_at=COALESCE(EXCLUDED.legals_accepted_at, tenant_kyc.legals_accepted_at),
       status=CASE WHEN $15 THEN 'pending' ELSE tenant_kyc.status END,
       reviewed_by=CASE WHEN $15 THEN NULL ELSE tenant_kyc.reviewed_by END,
       reviewed_at=CASE WHEN $15 THEN NULL ELSE tenant_kyc.reviewed_at END,
       reviewer_note=CASE WHEN $15 THEN NULL ELSE tenant_kyc.reviewer_note END,
       updated_at=now()`,
    [
      tenantId,
      ownerId,
      kyc.gst_number ?? null,
      kyc.gst_cert_s3_key ?? null,
      kyc.pan ?? null,
      kyc.business_name ?? null,
      kyc.business_type ?? null,
      kyc.business_address ?? null,
      kyc.product_categories ?? null,
      kyc.mobile ?? null,
      kyc.logo_s3_key ?? null,
      kyc.seal_s3_key ?? null,
      kyc.legals_accepted ? process.env.POLICY_VERSION || '1' : null,
      kyc.legals_accepted ? new Date().toISOString() : null,
      !!kyc.review_again,
      cleanWarehouse(kyc.warehouse),
      kyc.store_profile && Object.keys(kyc.store_profile).length ? JSON.stringify(kyc.store_profile) : null,
    ]
  )
}

function cleanWarehouse(wh: TenantWarehouse | null | undefined): string | null {
  if (!wh) return null
  const out: Record<string, string> = {}
  for (const k of ['originPincode', 'pickupLocation', 'sellerName', 'sellerAddress', 'sellerPhone'] as const) {
    const v = typeof wh[k] === 'string' ? wh[k]!.trim() : ''
    if (v) out[k] = v
  }
  return Object.keys(out).length ? JSON.stringify(out) : null
}

export async function getKyc(tenantId: string): Promise<TenantKyc | null> {
  const pool = controlPlanePool()
  const r = await pool.query(`SELECT * FROM tenant_kyc WHERE tenant_id=$1`, [tenantId])
  return r.rows[0] ?? null
}

/** The tenant's onboarding warehouse; falls back to the owner's onboarding draft for older stores. */
export async function getTenantWarehouse(tenantId: string): Promise<TenantWarehouse | null> {
  const pool = controlPlanePool()
  const r = await pool.query(
    `SELECT (SELECT warehouse FROM tenant_kyc WHERE tenant_id=$1) AS warehouse,
            (SELECT d.data->'wh' FROM owner_tenants ot JOIN onboarding_drafts d ON d.owner_id = ot.owner_id
              WHERE ot.tenant_id=$1 LIMIT 1) AS draft_wh`,
    [tenantId]
  )
  const row = r.rows[0]
  return (row?.warehouse as TenantWarehouse | null) ?? (row?.draft_wh as TenantWarehouse | null) ?? null
}

export async function approveKyc(tenantId: string, reviewerEmail: string): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `UPDATE tenant_kyc SET status='approved', reviewed_by=$2, reviewed_at=now(), updated_at=now() WHERE tenant_id=$1`,
    [tenantId, reviewerEmail]
  )
  // Approved but NOT paid yet → 'awaiting_payment'. The provisioning ENGINE (and 'provisioning'
  // status) only starts after subscription.charged — never before payment.
  // A services workspace applying for a store stays live; only its store application moves on.
  await pool.query(
    `UPDATE tenants SET
       status = CASE WHEN store_request IS NULL THEN 'awaiting_payment' ELSE status END,
       store_request = CASE WHEN store_request = 'pending_approval' THEN 'awaiting_payment' ELSE store_request END,
       updated_at=now()
     WHERE id=$1`,
    [tenantId]
  )
}

export async function rejectKyc(tenantId: string, reviewerEmail: string, note: string): Promise<void> {
  const pool = controlPlanePool()
  await pool.query(
    `UPDATE tenant_kyc SET status='rejected', reviewed_by=$2, reviewed_at=now(), reviewer_note=$3, updated_at=now() WHERE tenant_id=$1`,
    [tenantId, reviewerEmail, note]
  )
  // A rejected store application leaves the services workspace running; it can apply again.
  await pool.query(
    `UPDATE tenants SET
       status = CASE WHEN store_request IS NULL THEN 'rejected' ELSE status END,
       store_request = NULL, updated_at=now()
     WHERE id=$1`,
    [tenantId]
  )
}

// ── Social accounts + scheduled posts (Meta auto-posting) ─────────────────────
