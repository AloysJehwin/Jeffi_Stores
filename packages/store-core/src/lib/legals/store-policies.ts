import 'server-only'
import type { Policy } from '@/lib/legals/policies'
import { policies } from '@/lib/legals/policies'
import { buildTenantPolicies, withReturnCharge, type TenantLegalInfo } from '@/lib/legals/template'
import { INDIA_REGION } from '@/lib/region/store-region'

// The policies for whichever store the request belongs to: the flagship's static set, or on a
// tenant host the same text templated with that store's own identity at request time, in its
// version abroad for a store outside India.

const TTL_MS = 60 * 1000
const cache = new Map<string, { value: Policy[]; info: TenantLegalInfo; expiresAt: number }>()

export interface StoreLegalContext {
  /** null on the flagship. */
  slug: string | null
  info: TenantLegalInfo | null
}

async function currentSlug(): Promise<string | null> {
  const { resolveCurrentTenant } = await import('@/lib/catalog/brand')
  return (await resolveCurrentTenant().catch(() => null))?.slug ?? null
}

// The return charge the store keeps back from each return's refund, priced for the policy; none when it is zero.
async function returnCharge(currency?: string | null): Promise<string | undefined> {
  try {
    const [{ getBusinessValues }, { formatMoney }] = await Promise.all([import('@/lib/catalog/site-controls'), import('@jeffi/i18n')])
    const charge = Number((await getBusinessValues()).returnStandardCharge) || 0
    if (charge <= 0) return undefined
    return formatMoney(charge, { currency: currency || INDIA_REGION.currency, fractionDigits: Number.isInteger(charge) ? 0 : undefined })
  } catch {
    return undefined
  }
}

/** `country`: the store's, which decides whether its phone number is printed; `currency` prices its return charge. */
async function tenantLegalInfo(slug: string, country?: string, currency?: string): Promise<TenantLegalInfo> {
  const [controls, { queryMany }, { legalPhone }] = await Promise.all([
    import('@/lib/catalog/site-controls'),
    import('@/lib/shared/db'),
    import('@/lib/legals/eu-phone'),
  ])
  const identity = await controls.getStoreIdentity()
  const reach = country && country !== INDIA_REGION.country ? (await controls.getSiteControls().catch(() => null))?.reach : null
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
    [['business_legal_name', 'business_address', 'business_gstin', 'business_city', 'business_state', 'business_seal_url', 'business_representative', 'business_register', 'business_reg_number', 'business_vat_id']]
  ).catch(() => [])
  const m = Object.fromEntries(rows.map(r => [r.key, (r.value ?? '').trim()]))
  return {
    businessName: identity.name,
    slug,
    legalName: m.business_legal_name || undefined,
    address: m.business_address || '',
    gstin: m.business_gstin || undefined,
    email: identity.email || undefined,
    // Shoppers are never shown the store's phone number, except on the legal pages of a store in the EU.
    phone: legalPhone(identity.phone, country),
    messages: reach ? (['sms', 'whatsapp'] as const).filter(c => reach[c].length) : undefined,
    web: identity.web || undefined,
    jurisdiction: [m.business_city, m.business_state].filter(Boolean).join(', ') || undefined,
    city: m.business_city || undefined,
    logoUrl: identity.logoUrl || undefined,
    sealUrl: m.business_seal_url || undefined,
    representative: m.business_representative || undefined,
    register: m.business_register || undefined,
    registrationNumber: m.business_reg_number || undefined,
    vatId: m.business_vat_id || undefined,
    returnCharge: await returnCharge(currency),
  }
}

// getStoreRegion answers the last region it read, or India's, when a read fails; a throw reads as India too.
async function storeRegion() {
  const { getStoreRegion } = await import('@/lib/region/store-region-server')
  return getStoreRegion().catch(() => null)
}

async function load(): Promise<{ slug: string | null; value: Policy[]; info: TenantLegalInfo | null }> {
  const slug = await currentSlug()
  if (!slug) return { slug: null, value: withReturnCharge(policies, await returnCharge()), info: null }
  const hit = cache.get(slug)
  if (hit && Date.now() < hit.expiresAt) return { slug, value: hit.value, info: hit.info }
  const region = await storeRegion()
  const info = await tenantLegalInfo(slug, region?.country, region?.currency)
  const value = buildTenantPolicies(info, region)
  cache.set(slug, { value, info, expiresAt: Date.now() + TTL_MS })
  return { slug, value, info }
}

/** Settings a tenant's policy text is built from (tenantLegalInfo), minus the images. */
export const POLICY_INPUT_KEYS = ['return_standard_charge', 'business_name', 'business_email', 'business_phone', 'business_web', 'business_legal_name', 'business_address', 'business_gstin', 'business_city', 'business_state', 'business_representative', 'business_register', 'business_reg_number', 'business_vat_id']

/** Drops this process's copy of the store's policies, after one of their inputs changed. */
export function invalidateStorePolicies(slug?: string | null) {
  if (slug) cache.delete(slug)
  else cache.clear()
}

export async function getStorePolicies(): Promise<Policy[]> {
  return (await load()).value
}

export async function getStorePolicyBySlug(slug: string): Promise<Policy | undefined> {
  return (await load()).value.find(p => p.slug === slug)
}

export async function getStoreLegalContext(): Promise<StoreLegalContext> {
  const { slug, info } = await load()
  return { slug, info }
}

/** Download name for a policy PDF: `${slug}-${policy}.pdf`, `jeffistores-…` on the flagship. */
export function policyPdfName(storeSlug: string | null, policySlug: string): string {
  return `${storeSlug || 'jeffistores'}-${policySlug}.pdf`
}

/** Seal for a policy PDF: undefined on the flagship (its own seal), the store's seal or null on a tenant. */
export async function storeSealForPdf(ctx: StoreLegalContext): Promise<Buffer | null | undefined> {
  if (!ctx.slug) return undefined
  const url = ctx.info?.sealUrl
  if (!url || !/^https?:\/\//i.test(url)) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}
