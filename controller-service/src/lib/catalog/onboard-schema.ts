import { z } from 'zod'
import { ComputeSpecSchema } from '@controller/lib/compute/schema'
import { ADDON_IDS } from '@/lib/billing/addons'
import { ContactSchema } from '@controller/lib/domains/contact'
import { STORE_SOCIAL_LABELS, STORE_SOCIAL_NETWORKS, socialUrl, whatsappDigits, type StoreSocialNetwork } from '@/lib/catalog/store-socials'
import { categoryList, complianceProblem, isIsoDate, todayIst } from '@controller/lib/catalog/compliance'
import { GSTIN_MESSAGE, GSTIN_SHAPE, PAN_MESSAGE, PAN_SHAPE } from '@controller/lib/catalog/tax-ids'
import { getStateCode } from '@/lib/catalog/gst'
import { ENTITY_TYPES, checkGstin, checkPan, type EntityType } from '@controller/lib/kyb/ids'
import { KYB_DOCS, docNumberProblem, registrationDocsFor } from '@controller/lib/kyb/requirements'
import { addressIssue, addressProblem, intlComplianceProblem, isE164, isIntlKybDoc, postcodeIssue, taxIdProblem, type AddressIssue } from '@controller/lib/kyb/intl'
import { countryInfo, isSupportedStoreCurrency, isValidTimeZone } from '@jeffi/i18n'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?\d{8,15}$/

/**
 * KYB business details (lib/kyb): the store wizard and the services sign-up both ask for them. tenant_kyc.business_type
 * keeps its five values; entityType is one of the ten ENTITY_TYPES.
 */
export const KybProfileFields = {
  entityType: z.enum(ENTITY_TYPES.map(e => e.id) as [EntityType, ...EntityType[]], { error: 'Pick the business type' }),
  addressLine: z.string().trim().min(3, 'Enter the business address').max(300),
  city: z.string().trim().min(2, 'Enter the city').max(100),
  // A state GST knows, so a GSTIN's state code can be checked against it.
  state: z
    .string()
    .trim()
    .refine(s => !!getStateCode(s), 'Pick the state'),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, 'Enter the 6-digit PIN code'),
  authorizedName: z.string().trim().min(2, 'Enter who signs for the business').max(120),
  authorizedDesignation: z.string().trim().min(2, 'Enter the signatory’s designation').max(80),
}

const KybDocUpload = z.object({
  s3Key: z.string().min(1).max(512),
  fileName: z.string().max(255).optional(),
  number: z.string().trim().max(64).optional(),
  expiresOn: z.string().max(10).optional(),
  // The owner's word on a document whose check in the wizard didn't match: its owner_note.
  ownerNote: z.string().trim().max(1000).optional(),
})

/**
 * Where the business is based, from the Plan step, with the Store step's currency and time zone. Left out for India,
 * so an Indian application is what it always was. The zone must be one of the country's own.
 */
export const SignupRegionSchema = z
  .object({
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine(c => countryInfo(c) !== null, 'Choose the country your business is based in'),
    currency: z.string().trim().toUpperCase().refine(isSupportedStoreCurrency, 'Choose a currency we support').optional(),
    timeZone: z.string().trim().refine(isValidTimeZone, 'Choose a time zone').optional(),
  })
  .superRefine((r, ctx) => {
    const info = countryInfo(r.country)
    if (!info) return
    if (r.timeZone && !info.timeZones.includes(r.timeZone)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['timeZone'], message: 'Choose a time zone in that country' })
    }
    if (r.country === HOME_COUNTRY && r.currency && r.currency !== info.currency) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['currency'], message: 'Stores in India sell in its own currency' })
    }
  })
export type SignupRegion = z.infer<typeof SignupRegionSchema>

/** A store application's fields, in and outside India; OnboardSchema and IntlOnboardSchema add each one's rules. */
const OnboardBase = z
  .object({
    // Where the business is based; absent means India (lib/region/tenant-region.ts signupRegion).
    region: SignupRegionSchema.optional(),
    // Plan
    planSlug: z.enum(['basic', 'growth', 'pro', 'enterprise']),
    billingInterval: z.enum(['monthly', 'yearly']).default('monthly'),
    // Server size, when owners choose it (COMPUTE_SPEC_ENABLED); otherwise the plan's default applies later.
    compute: ComputeSpecSchema.optional(),
    extraServices: z.array(z.enum(['messaging', 'documents'])).default([]),
    // Add-ons to switch on from the wallet once the store is live (lib/billing/requested-addons.ts).
    addons: z.array(z.enum(ADDON_IDS)).max(ADDON_IDS.length).default([]),
    // Store
    displayName: z.string().min(1).max(200),
    slug: z.string().min(3).max(63),
    productCategories: z.string().optional(),
    // What the generated site shows (tenant_kyc.store_profile → site_settings at provisioning).
    tagline: z.string().trim().max(120).optional(),
    about: z.string().trim().max(600).optional(),
    contact: z
      .object({
        phone: z.string().trim().max(20).optional(),
        whatsapp: z.string().trim().max(40).optional(),
        email: z.string().trim().max(200).optional(),
        address: z.string().trim().max(300).optional(),
        city: z.string().trim().max(80).optional(),
        state: z.string().trim().max(80).optional(),
        pincode: z.string().trim().max(10).optional(),
      })
      .optional(),
    socials: z.record(z.string(), z.string().max(300)).optional(),
    // Licences & certificates (lib/catalog/compliance.ts): the answers, and each required document's upload.
    compliance: z
      .object({
        answers: z.record(z.string(), z.boolean()).default({}),
        docs: z
          .record(
            z.string(),
            z.object({
              s3Key: z.string().min(1).max(512),
              fileName: z.string().max(255).optional(),
              number: z.string().trim().max(64).optional(),
              expiresOn: z.string().max(10).optional(),
            })
          )
          .default({}),
      })
      .optional(),
    // Business
    // The owner's own name. Sign-in only supplies the name on their email account, which is not
    // necessarily what belongs on the admin access certificate.
    ownerName: z.string().trim().min(2, 'Enter your full name').max(200),
    businessName: z.string().min(1).max(200),
    businessType: z.enum(['proprietor', 'partnership', 'pvt_ltd', 'llp', 'other']),
    // A length check let a dummy like F6TRYCYT56 through.
    pan: z.string().trim().toUpperCase().regex(PAN_SHAPE, PAN_MESSAGE),
    // The one-line address older readers keep; the wizard builds it from the KYB address parts.
    businessAddress: z.string().min(5),
    // GST: required when the business is registered (gstRegistered, checked below); below the turnover threshold a
    // business gives a reason and a registration proof instead.
    gstNumber: z
      .string()
      .trim()
      .toUpperCase()
      .default('')
      .refine(v => v === '' || GSTIN_SHAPE.test(v), GSTIN_MESSAGE),
    // KYB (lib/kyb): the structured details, the GST answer and the documents (lib/kyb/requirements.ts KYB_DOCS): the PAN
    // card, then the GST certificate or, without GST, a reason and a registration proof.
    ...KybProfileFields,
    tradeName: z.string().trim().max(200).optional(),
    gstRegistered: z.boolean({ error: 'Tell us whether the business is registered for GST' }),
    gstExemptReason: z.enum(['below_threshold', 'exempt_supplies', 'applied', 'other']).optional(),
    gstExemptNote: z.string().trim().max(500).optional(),
    kybDocs: z.record(z.string(), KybDocUpload).default({}),
    // Warehouse (optional)
    dailyPayout: z.boolean().optional(),
    ownDelhivery: z.boolean().optional(),
    // Own-Delhivery token (only meaningful when ownDelhivery). Sent once to the submit route and
    // encrypted there — never round-trips the cleartext draft, like the Razorpay secret.
    delhiveryToken: z.string().optional(),
    ownShiprocket: z.boolean().optional(),
    // Own-Shiprocket API-user login (only meaningful when ownShiprocket); encrypted at submit like the token.
    shiprocketEmail: z.string().trim().max(200).optional(),
    shiprocketPassword: z.string().max(200).optional(),
    warehouse: z
      .object({
        // 6 digits when given. A malformed pincode is worse than none: it reaches Razorpay and
        // Delhivery as if it were real.
        originPincode: z
          .string()
          .regex(/^\d{6}$/, 'Pincode must be 6 digits')
          .optional(),
        pickupLocation: z.string().optional(),
        sellerName: z.string().optional(),
        sellerAddress: z.string().optional(),
        sellerPhone: z.string().optional(),
      })
      .optional(),
    // Bank
    ownRazorpay: z.boolean().optional(),
    // Own-Razorpay creds (only meaningful when ownRazorpay). key_secret/webhook_secret are sent
    // once to the submit route and encrypted there — they never round-trip the cleartext draft.
    razorpayKeyId: z.string().optional(),
    razorpayKeySecret: z.string().optional(),
    razorpayWebhookSecret: z.string().optional(),
    // Restore-on-re-onboard — owner opted to restore a prior deprovisioned store's data.
    restorePreviousData: z.boolean().optional(),
    // What to bring back from the archive a deprovision kept for this owner.
    restore: z
      .object({ archiveId: z.string().uuid(), database: z.boolean(), media: z.boolean(), config: z.boolean() })
      .optional(),
    // Branding & legals (the logo is uploaded in the Store step)
    mobile: z.string().optional(),
    logoS3Key: z.string().optional(),
    sealS3Key: z.string().optional(),
    legalsAccepted: z.boolean().optional(),
    // A domain to buy from the wallet once the store is approved (lib/domains/orders.ts requestDomain).
    domain: z.object({ name: z.string().min(3).max(253), contact: ContactSchema }).optional(),
  })

/**
 * Onboarding payload validation.
 *
 * Lives here rather than in the route because a Next route module may only export handlers,
 * and this schema decides whether a store can go live at all — it needs to be testable.
 */
export const OnboardSchema = OnboardBase
  .superRefine((d, ctx) => {
    // A store cannot go live without a pincode we can give Razorpay and Delhivery.
    //
    // Both fields were loose enough to let a store through with neither: businessAddress only
    // had min(5), so "fgugcijhvb" passed, and originPincode was optional with no format check.
    // Razorpay then rejected the linked account with "The postal code must be an integer", which
    // aborted the stakeholder and settlement bank too — the store went live unable to be paid.
    // Failing here, against the field the owner can actually fix, beats failing at Razorpay.
    const fromWarehouse = d.warehouse?.originPincode
    const fromAddress = d.businessAddress.match(/\b(\d{6})\b/)?.[1]
    if (!fromWarehouse && !fromAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['warehouse', 'originPincode'],
        message: 'A 6-digit pincode is required — add it here or include it in the business address',
      })
    }

    // Collecting on your own Razorpay account needs the keys to collect with.
    if (d.ownRazorpay && (!d.razorpayKeyId?.trim() || !d.razorpayKeySecret?.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['razorpayKeySecret'],
        message: 'Razorpay Key ID and Key Secret are required to collect on your own account',
      })
    }

    // Shipping on your own Delhivery account needs the token to sign shipment calls with.
    if (d.ownDelhivery && !d.delhiveryToken?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['delhiveryToken'],
        message: 'A Delhivery API token is required to ship on your own account',
      })
    }

    if (d.ownShiprocket && (!d.shiprocketEmail?.trim() || !d.shiprocketPassword)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['shiprocketPassword'],
        message: 'A Shiprocket API user email and password are required to ship on your own account',
      })
    }

    // The store's contacts and social links go on its site as they are, so each must be usable.
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })
    const c = d.contact ?? {}
    if (c.email && !EMAIL.test(c.email)) issue(['contact', 'email'], 'Enter a valid email for your store')
    if (c.phone && !PHONE.test(c.phone.replace(/[\s-]/g, ''))) issue(['contact', 'phone'], 'Enter a valid phone number for your store')
    if (c.whatsapp && whatsappDigits(c.whatsapp) === null) issue(['contact', 'whatsapp'], 'Enter a valid WhatsApp number')
    if (c.pincode && !/^\d{6}$/.test(c.pincode)) issue(['contact', 'pincode'], 'The PIN code must be 6 digits')
    for (const [network, value] of Object.entries(d.socials ?? {})) {
      if (!(STORE_SOCIAL_NETWORKS as readonly string[]).includes(network)) issue(['socials', network], 'Unknown social network')
      else if (socialUrl(network as StoreSocialNetwork, value) === null)
        issue(['socials', network], `Enter your ${STORE_SOCIAL_LABELS[network as StoreSocialNetwork]} profile link or handle`)
    }

    // Licences: checked again here against the categories (the wizard checks as the owner types).
    const licences = complianceProblem(categoryList(d.productCategories), d.compliance ?? { answers: {}, docs: {} })
    if (licences) issue(['compliance'], `Licences & certificates: ${licences}`)

    // KYB, as the wizard checks it: a PAN that suits the business type and its card; a registered business's GSTIN (its
    // PAN and state) and certificate; otherwise a reason and a registration proof that suits the business type.
    const docs = d.kybDocs ?? {}
    for (const t of Object.keys(docs)) if (!Object.prototype.hasOwnProperty.call(KYB_DOCS, t) || isIntlKybDoc(t)) issue(['kybDocs', t], 'Unknown document type')
    if (PAN_SHAPE.test(d.pan)) {
      const pan = checkPan(d.pan, d.entityType)
      if (!pan.ok) issue(['pan'], pan.problem!)
    }
    if (!docs.pan_card) issue(['kybDocs', 'pan_card'], 'Upload your PAN card')
    if (d.gstRegistered) {
      const gst = d.gstNumber ? checkGstin(d.gstNumber, { pan: d.pan, state: d.state }) : { ok: false, problem: 'Enter your GSTIN' }
      if (!gst.ok) issue(['gstNumber'], gst.problem!)
      if (!docs.gst_cert) issue(['kybDocs', 'gst_cert'], 'Upload your GST registration certificate')
    } else if (d.gstRegistered === false) {
      if (!d.gstExemptReason) issue(['gstExemptReason'], 'Tell us why the business isn’t registered for GST')
      else if (d.gstExemptReason === 'other' && (d.gstExemptNote ?? '').length < 10) issue(['gstExemptNote'], 'Tell us why the business isn’t registered for GST')
      const options = registrationDocsFor(d.entityType)
      const proof = options.find(t => docs[t])
      if (!proof) issue(['kybDocs'], `Without GST, upload a registration proof: ${options.map(t => KYB_DOCS[t].label).join(', or ')}`)
      else {
        const number = docNumberProblem(proof, docs[proof].number)
        if (number) issue(['kybDocs', proof, 'number'], number)
        const exp = docs[proof].expiresOn
        if (exp && (!isIsoDate(exp) || exp < todayIst())) issue(['kybDocs', proof, 'expiresOn'], 'Enter an expiry date that hasn’t passed')
      }
    }
  })

const ADDRESS_PATH: Record<AddressIssue, string> = {
  line1: 'addressLine',
  city: 'city',
  regionMissing: 'state',
  regionCheck: 'state',
  postcodeMissing: 'pincode',
  postcodeCheck: 'pincode',
}
const notOffered = { error: 'Not offered outside India' }

/**
 * A store outside India (lib/kyb/intl.ts; D10, D18): the legal name, an address in the country's own format, a photo
 * ID, proof of address, the business registration when it has one, and a tax ID that EU and UK stores must give. No
 * PAN, business type or GST, and no Indian couriers or payout accounts: shipping and payouts are manual there.
 */
export const IntlOnboardSchema = OnboardBase.extend({
  region: SignupRegionSchema,
  businessType: z.enum(['proprietor', 'partnership', 'pvt_ltd', 'llp', 'other']).optional(),
  pan: z.string().optional(),
  entityType: KybProfileFields.entityType.optional(),
  // A VAT number, sales tax or business number; kept in tenant_kyc.pan (lib/kyb/intl.ts normalizeTaxId).
  taxId: z.string().trim().max(32).default(''),
  state: z.string().trim().max(64).default(''),
  pincode: z.string().trim().max(10).default(''),
  authorizedDesignation: z.string().trim().max(80).optional(),
  gstRegistered: z.boolean().optional(),
  ownDelhivery: z.literal(false, notOffered).optional(),
  ownShiprocket: z.literal(false, notOffered).optional(),
  ownRazorpay: z.literal(false, notOffered).optional(),
  warehouse: z
    .object({
      originPincode: z.string().trim().max(10).optional(),
      pickupLocation: z.string().optional(),
      sellerName: z.string().optional(),
      sellerAddress: z.string().optional(),
      sellerPhone: z.string().optional(),
    })
    .optional(),
}).superRefine((d, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })
  const country = d.region.country
  if (country === HOME_COUNTRY) issue(['region', 'country'], 'A store in India applies with its PAN and GST details')

  const a = addressIssue(country, { line1: d.addressLine, city: d.city, region: d.state, postcode: d.pincode })
  if (a) issue([ADDRESS_PATH[a]], addressProblem(country, a))
  const tax = taxIdProblem(country, d.taxId)
  if (tax) issue(['taxId'], tax)

  // Phones as E.164: the Indian mobile rule doesn't apply here.
  if (d.mobile && !isE164(d.mobile)) issue(['mobile'], 'Enter your mobile number with its country code')
  const wh = d.warehouse
  if (wh?.sellerPhone && !isE164(wh.sellerPhone)) issue(['warehouse', 'sellerPhone'], 'Enter the pickup phone number with its country code')
  const pickup = wh?.originPincode ? postcodeIssue(country, wh.originPincode) : null
  if (pickup) issue(['warehouse', 'originPincode'], addressProblem(country, pickup))

  // The store's contacts and social links, as OnboardSchema checks them, with the country's postcode.
  const c = d.contact ?? {}
  if (c.email && !EMAIL.test(c.email)) issue(['contact', 'email'], 'Enter a valid email for your store')
  if (c.phone && !PHONE.test(c.phone.replace(/[\s-]/g, ''))) issue(['contact', 'phone'], 'Enter a valid phone number for your store')
  if (c.whatsapp && whatsappDigits(c.whatsapp) === null) issue(['contact', 'whatsapp'], 'Enter a valid WhatsApp number')
  const contactPostcode = c.pincode ? postcodeIssue(country, c.pincode) : null
  if (contactPostcode) issue(['contact', 'pincode'], addressProblem(country, contactPostcode))
  for (const [network, value] of Object.entries(d.socials ?? {})) {
    if (!(STORE_SOCIAL_NETWORKS as readonly string[]).includes(network)) issue(['socials', network], 'Unknown social network')
    else if (socialUrl(network as StoreSocialNetwork, value) === null)
      issue(['socials', network], `Enter your ${STORE_SOCIAL_LABELS[network as StoreSocialNetwork]} profile link or handle`)
  }

  const licences = intlComplianceProblem(d.compliance?.answers)
  if (licences) issue(['compliance'], `Licences & certificates: ${licences}`)

  // KYB documents (D18): only this set; the registration certificate comes with its number.
  const docs = d.kybDocs ?? {}
  for (const t of Object.keys(docs)) if (!isIntlKybDoc(t)) issue(['kybDocs', t], 'Unknown document type')
  if (!docs.photo_id) issue(['kybDocs', 'photo_id'], 'Upload your photo ID')
  if (!docs.address_proof) issue(['kybDocs', 'address_proof'], 'Upload your proof of address')
  if (docs.business_reg) {
    const n = docNumberProblem('business_reg', docs.business_reg.number)
    if (n) issue(['kybDocs', 'business_reg', 'number'], n)
  }
})
export type IntlOnboard = z.infer<typeof IntlOnboardSchema>
