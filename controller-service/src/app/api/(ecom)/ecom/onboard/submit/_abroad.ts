// A store application from outside India (lib/kyb/intl.ts): route.ts's steps with the country's own business details
// and documents, and no PAN, GST, Indian licences, Indian couriers or payout account (payouts are manual there).
import { NextResponse, after } from 'next/server'
import { countryInfo } from '@jeffi/i18n'
import { applyStoreUpgrade, createTenant, linkOwnerTenant, ownerPhoneE164, requestServiceApproval, saveKyc, updateOwnerName } from '@/lib/tenant-registry'
import { IntlOnboardSchema, SignupRegionSchema } from '@controller/lib/catalog/onboard-schema'
import { saveDesiredCompute } from '@controller/lib/compute/store'
import { setRequestedAddons } from '@/lib/billing/requested-addons'
import { kycKeyPrefix } from '@controller/lib/catalog/kyc-upload'
import { formatDocNumber } from '@controller/lib/kyb/requirements'
import { normalizeTaxId } from '@controller/lib/kyb/intl'
import { listKybDocuments, saveKybProfile, setOwnerNote, upsertKybDocument } from '@controller/lib/kyb/store'
import { queueRecheck } from '@controller/lib/kyb/analyze'
import { HOME_COUNTRY, normalCountry, signupAccess } from '@controller/lib/region/signup-countries'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { saveSignupRegion } from '@controller/lib/region/tenant-region'
import { invoiceStoreDesign } from '@controller/lib/site-studio/design-payment'
import { controllerApi } from '@/lib/i18n/api-text'
import { chooseCompute, finishApplication, storeProfile } from './_shared'

/** The country of an application from outside India; null for India or a country we don't know. */
export function abroadCountry(raw: unknown): string | null {
  const given = (raw as { region?: { country?: unknown } } | null)?.region?.country
  const code = normalCountry(typeof given === 'string' ? given : '')
  return code !== HOME_COUNTRY && countryInfo(code) ? code : null
}

const NO_OWN_ACCOUNTS = { ownDelhivery: false, ownShiprocket: false, ownRazorpay: false }

export async function submitAbroad(owner: { id: string; email: string }, upgrade: { id: string; slug: string } | null, raw: unknown): Promise<NextResponse> {
  // The country's gate first: a closed country hears that, not what its form still lacks.
  const region = SignupRegionSchema.safeParse((raw as { region?: unknown }).region)
  if (!region.success) return NextResponse.json({ error: region.error.issues[0]?.message }, { status: 400 })
  if (signupAccess(region.data.country, await intlSignupsEnabled()) !== 'open') {
    return NextResponse.json({ error: await controllerApi('notAllowed'), code: 'signup_country_closed' }, { status: 403 })
  }
  const parsed = IntlOnboardSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const d = parsed.data
  const country = d.region.country

  if (!d.legalsAccepted) return NextResponse.json({ error: 'Please accept the legal terms to continue.' }, { status: 400 })
  // The KYB documents (the schema checked which are needed), each this owner's upload.
  const kybDocs = Object.entries(d.kybDocs)
  if (kybDocs.some(([, doc]) => !doc.s3Key.startsWith(kycKeyPrefix(owner.id)))) {
    return NextResponse.json({ error: 'Upload your ID and proof of address again in the Business step, then submit.' }, { status: 400 })
  }

  const compute = await chooseCompute(d)
  if (compute instanceof NextResponse) return compute

  const result = upgrade
    ? await applyStoreUpgrade(upgrade.id, { ...d, ...NO_OWN_ACCOUNTS }).then(r => (r.ok ? { ok: true as const, tenantId: upgrade.id, slug: upgrade.slug } : r))
    : await createTenant({
        slug: d.slug,
        displayName: d.displayName,
        planSlug: d.planSlug,
        billingInterval: d.billingInterval,
        dailyPayout: d.dailyPayout,
        ...NO_OWN_ACCOUNTS,
        warehouse: d.warehouse,
        status: 'pending_approval',
        serviceTypes: ['store', ...d.extraServices],
        reclaimForOwnerId: owner.id,
      })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })

  if (!upgrade) await linkOwnerTenant(owner.id, result.tenantId)
  // The site design paid for in Your site gets its invoice (an export) now that the store exists.
  await invoiceStoreDesign(owner.id, result.tenantId).catch(() => {})
  if (!upgrade && d.extraServices.length) await requestServiceApproval(result.tenantId, d.extraServices)
  await saveSignupRegion(result.tenantId, d.region)
  await saveDesiredCompute(result.tenantId, compute)
  // SMS and WhatsApp wait for a number of the store's own: Billing offers the add-on once staff have bound one.
  await setRequestedAddons(result.tenantId, d.addons.filter(a => a !== 'messaging')).catch(e => console.warn('[onboard] add-ons not saved', e?.message || e))
  await updateOwnerName(owner.id, d.ownerName)

  // The tax ID sits where an Indian store keeps its PAN (our invoice reads it for the reverse charge); no business type or GST.
  const taxId = normalizeTaxId(country, d.taxId) || null
  await saveKyc(result.tenantId, owner.id, {
    gst_number: null,
    gst_cert_s3_key: null,
    pan: taxId,
    business_name: d.businessName,
    business_type: null,
    business_address: d.businessAddress,
    product_categories: d.productCategories ?? null,
    mobile: ownerPhoneE164(d.mobile),
    logo_s3_key: d.logoS3Key ?? null,
    seal_s3_key: d.sealS3Key ?? null,
    warehouse: d.warehouse ?? null,
    store_profile: storeProfile(d),
    legals_accepted: true,
    review_again: !!upgrade,
  })

  // KYB: the answers and documents, checked automatically once the response is sent (route.ts does the same).
  try {
    await saveKybProfile(result.tenantId, owner.id, {
      legalName: d.businessName,
      tradeName: d.tradeName || null,
      addressLine: d.addressLine,
      city: d.city,
      state: d.state,
      pincode: d.pincode.toUpperCase(),
      authorizedName: d.authorizedName,
      authorizedDesignation: d.authorizedDesignation || null,
      pan: taxId ?? '',
    })
    const onFile = new Map((await listKybDocuments(result.tenantId)).map(r => [r.doc_type, r.s3_key]))
    for (const [docType, doc] of kybDocs) {
      if (onFile.get(docType) !== doc.s3Key) {
        const number = doc.number ? formatDocNumber(docType, doc.number) : null
        await upsertKybDocument(result.tenantId, owner.id, { docType, number, expiresOn: doc.expiresOn || null, s3Key: doc.s3Key, fileName: doc.fileName ?? null })
      }
      if (doc.ownerNote) await setOwnerNote(result.tenantId, docType, doc.ownerNote)
    }
    const job = await queueRecheck(result.tenantId, { all: true })
    if (job.count) after(job.run)
  } catch (e) {
    console.error('[onboard] KYB not saved', (e as Error)?.message || e)
  }

  return finishApplication(owner, d, !!upgrade, result, true)
}
