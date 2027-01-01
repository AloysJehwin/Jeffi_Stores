import 'server-only'
import {
  getTenantWarehouse,
  getOwnerBankAccount,
  getOwnerBankWithRoute,
  persistLinkedAccountToOwnerBank,
  recordTenantStepEvent,
  saveLinkedAccountId,
  type getKyc,
  type getOwnerById,
  type TenantRow as Tenant,
} from '@/lib/tenant-registry'
import {
  configureRouteSettlement,
  createLinkedAccount,
  createRouteStakeholder,
  inferProfileCategory,
  isValidCompanyPan,
  mapBusinessType,
  normalizeIndianPhone,
} from '@/lib/payments/razorpay-route'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'

// A store's Razorpay Route account: the linked account, its stakeholder and the bank it settles to. Run at approval and
// again from the store's billing page; each part is safe to repeat. A part that fails is recorded on the store's log and
// alerted, for without all three a store can sell but never be paid.

type Kyc = NonNullable<Awaited<ReturnType<typeof getKyc>>>
type Owner = NonNullable<Awaited<ReturnType<typeof getOwnerById>>>
export type PayoutPart = 'account' | 'stakeholder' | 'bank'
export interface PayoutSetup {
  linkedAccountId: string | null
  problems: { part: PayoutPart; reason: string }[]
}

const STEP: Record<PayoutPart, string> = {
  account: 'razorpay_linked_account',
  stakeholder: 'razorpay_route_stakeholder',
  bank: 'razorpay_route_bank',
}
const reasonOf = (e: any): string => e?.error?.description ?? e?.message ?? 'unknown error'

async function report(tenant: Tenant, part: PayoutPart, reason: string, detail: Record<string, unknown> = {}): Promise<void> {
  process.stderr.write(`[route] ${STEP[part]} failed for ${tenant.id}: ${reason}\n`)
  try {
    await recordTenantStepEvent(tenant.id, STEP[part], 'error', reason, detail)
  } catch {
    // The alert below still goes out.
  }
  try {
    const { alertProvisioningFailure } = await import('@controller/lib/provisioning/alerts')
    await alertProvisioningFailure(tenant.slug, STEP[part], reason, tenant.id)
  } catch {
    // The alert must never hide the failure it reports.
  }
}

/** The account's id: the store's, else one its owner kept from an earlier store, else a new one. */
async function linkedAccount(tenant: Tenant, kyc: Kyc, owner: Owner): Promise<string> {
  if (tenant.razorpay_linked_account_id) return tenant.razorpay_linked_account_id
  // Razorpay allows one linked account per email, so a returning owner's is used again.
  const kept = (await getOwnerBankWithRoute(kyc.owner_id).catch(() => null))?.linkedAccountId
  if (kept) {
    await saveLinkedAccountId(tenant.id, kept).catch(() => {})
    await persistLinkedAccountToOwnerBank(kyc.owner_id, kept).catch(() => {})
    return kept
  }

  // The pickup details saved with the application, else the draft's.
  const wh = await getTenantWarehouse(tenant.id).catch(() => null)
  const ownerPhone = normalizeIndianPhone(wh?.sellerPhone) ?? normalizeIndianPhone(kyc.mobile)
  if (!ownerPhone) throw new Error('no valid Indian mobile number on the application: neither the pickup phone nor the owner mobile')
  const address = kyc.business_address ?? ''
  const parts = address.split(',').map(s => s.trim())
  // The pincode the owner entered, else a 6-digit one in the address; Razorpay refuses an empty one.
  const pin = String(wh?.originPincode ?? '').replace(/\D/g, '')
  const postalCode = /^\d{6}$/.test(pin) ? pin : address.match(/\b(\d{6})\b/)?.[1] || ''
  if (!postalCode) throw new Error('no usable 6-digit postal code — checked the pickup PIN code and the business address of the application')
  // Razorpay checks the state's name, so it comes from the pincode, never from the free-text address.
  const state = stateFromPincode(postalCode)
  if (!state) {
    throw new Error(`cannot determine the state from pincode ${postalCode} — its postal circle spans more than one state, so it must be set on the KYC record`)
  }
  const businessType = mapBusinessType(kyc.business_type ?? 'other')
  // Left out rather than refused; usually a person's PAN typed for a firm.
  if (kyc.pan && !isValidCompanyPan(kyc.pan, businessType)) {
    process.stderr.write(
      `[route] company PAN not registered for ${tenant.id}: PAN holder type '${kyc.pan.trim().toUpperCase()[3]}' ` +
        `does not match business type ${businessType} — add it from the Razorpay dashboard\n`
    )
  }
  const { category, subcategory } = inferProfileCategory(kyc.product_categories)
  const id = await createLinkedAccount({
    businessName: kyc.business_name ?? tenant.display_name,
    businessType,
    legalBusinessName: kyc.business_name ?? tenant.display_name,
    profileCategory: category,
    profileSubcategory: subcategory,
    ownerEmail: owner.email,
    ownerPhone,
    ownerName: owner.name ?? owner.email,
    pan: kyc.pan ?? '',
    gstNumber: kyc.gst_number ?? undefined,
    streetAddress: kyc.address_line?.trim() || (parts[0] ?? ''),
    // Older applications have the joined address only: "…, city, state, PIN code" or "…, city, state PIN code".
    city: kyc.address_city?.trim() || parts[parts.length - (/^\d{6}$/.test(parts[parts.length - 1]) ? 3 : 2)] || 'India',
    state,
    postalCode,
  })
  await saveLinkedAccountId(tenant.id, id)
  // On the owner's bank row too: the only place it survives if this store is rolled back.
  await persistLinkedAccountToOwnerBank(kyc.owner_id, id).catch(() => {})
  return id
}

export async function setUpPayoutAccount(tenant: Tenant, kyc: Kyc, owner: Owner): Promise<PayoutSetup> {
  const problems: PayoutSetup['problems'] = []
  const failed = async (part: PayoutPart, reason: string, detail?: Record<string, unknown>) => {
    problems.push({ part, reason })
    await report(tenant, part, reason, detail)
  }

  let linkedAccountId: string
  try {
    linkedAccountId = await linkedAccount(tenant, kyc, owner)
  } catch (e: any) {
    await failed('account', reasonOf(e), { code: e?.error?.code ?? null, field: e?.error?.field ?? null, step: e?.error?.step ?? null, businessType: kyc.business_type ?? null })
    return { linkedAccountId: null, problems }
  }

  try {
    await createRouteStakeholder(linkedAccountId, { name: kyc.business_name ?? owner.name ?? owner.email, email: owner.email, pan: kyc.pan ?? undefined })
  } catch (e) {
    await failed('stakeholder', reasonOf(e))
  }
  const bank = await getOwnerBankAccount(kyc.owner_id).catch(() => null)
  if (!bank) await failed('bank', 'no bank account on file')
  else {
    const r = await configureRouteSettlement(linkedAccountId, { accountNumber: bank.account_number, ifsc: bank.ifsc, beneficiaryName: bank.verified_name ?? bank.holder_name })
    if (!r.ok) await failed('bank', r.error ?? 'unknown error')
  }
  return { linkedAccountId, problems }
}
