import { NextRequest, NextResponse, after } from 'next/server'
import { cookies } from 'next/headers'
import type { z } from 'zod'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import {
  createTenant,
  linkOwnerTenant,
  hasVerifiedBank,
  saveSubscriptionId,
  listPlans,
  getOwnerTenants,
  saveKyc,
  markDraftSubmitted,
  getDraft,
  saveDraft,
  saveIntegrationCredential,
  updateOwnerName,
  hasService,
  applyStoreUpgrade,
  requestServiceApproval,
} from '@/lib/tenant-registry'
import { sendKycSubmittedEmail } from '@/lib/shared/ecom-emails'
import { OnboardSchema } from '@controller/lib/catalog/onboard-schema'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { dedicatedCapacityError } from '@controller/lib/k8s/capacity'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'
import { getProvider } from '@/lib/shipping/providers'
import { computeSpecEnabled, getCatalog, planCompute } from '@controller/lib/compute/catalog'
import { presetSpec } from '@/lib/compute/presets'
import { quoteForPlan } from '@controller/lib/compute/quote'
import { saveDesiredCompute } from '@controller/lib/compute/store'
import type { ComputeSpec } from '@/lib/compute/spec'
import { setRequestedAddons } from '@/lib/billing/requested-addons'
import { requestDomain } from '@controller/lib/domains/orders'
import { categoryList, cleanDocNumber, compliancePlan, requiredDocs } from '@controller/lib/catalog/compliance'
import { saveComplianceDocuments } from '@controller/lib/catalog/compliance-docs'
import { kycKeyPrefix } from '@controller/lib/catalog/kyc-upload'
import { cleanSocials, whatsappDigits } from '@/lib/catalog/store-socials'
import { kycBusinessType } from '@controller/lib/kyb/ids'
import { formatDocNumber } from '@controller/lib/kyb/requirements'
import { listKybDocuments, saveKybProfile, setGstCertKey, setOwnerNote, upsertKybDocument } from '@controller/lib/kyb/store'
import { queueRecheck } from '@controller/lib/kyb/analyze'
import { REVIEW_STEP } from '@controller/app/(ecom)/ecom/onboard/steps'
import { signupAccess } from '@controller/lib/region/signup-countries'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { saveSignupRegion } from '@controller/lib/region/tenant-region'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  // One store per owner. A services workspace without a store applies for one on its own tenant.
  // A terminated (deprovisioned) store does not count: its owner may apply again.
  const existing = (await getOwnerTenants(owner.id)).filter(t => t.status !== 'terminated')
  const upgrade = existing.length === 1 && !hasService(existing[0], 'store') && !existing[0].store_request ? existing[0] : null
  if (existing.length > 0 && !upgrade) return NextResponse.json({ error: 'You already have a store.' }, { status: 400 })

  // Bank must be verified before submitting
  if (!(await hasVerifiedBank(owner.id))) {
    return NextResponse.json({ error: 'Please verify your bank account before submitting.' }, { status: 400 })
  }

  const raw = await request.json().catch(() => null)
  if (!raw) return NextResponse.json({ error: await controllerApi('invalidJson') }, { status: 400 })
  const parsed = OnboardSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })

  const d = parsed.data

  // A store outside India applies only once international sign-ups are open, and only from an offered country.
  if (d.region && signupAccess(d.region.country, await intlSignupsEnabled()) !== 'open') {
    return NextResponse.json({ error: await controllerApi('notAllowed'), code: 'signup_country_closed' }, { status: 403 })
  }

  // Legal consent is required to generate the tenant's legal pages.
  if (!d.legalsAccepted) {
    return NextResponse.json({ error: 'Please accept the legal terms to continue.' }, { status: 400 })
  }

  // The licences the categories need (the schema checked each is complete), each uploaded by this owner as that type.
  const licences = requiredDocs(compliancePlan(categoryList(d.productCategories)), d.compliance?.answers ?? {}).map(({ doc, category }) => ({
    doc,
    category,
    upload: d.compliance?.docs?.[doc],
  }))
  if (licences.some(l => !l.upload?.s3Key.startsWith(kycKeyPrefix(owner.id, l.doc)))) {
    return NextResponse.json({ error: 'Upload your licences again in the Store step, then submit.' }, { status: 400 })
  }
  // The KYB documents (the schema checked which are needed), each this owner's upload. A GST certificate only with GST.
  const kybDocs = Object.entries(d.kybDocs).filter(([docType]) => docType !== 'gst_cert' || d.gstRegistered)
  const gstCert = d.gstRegistered ? d.kybDocs.gst_cert : undefined
  if (kybDocs.some(([, doc]) => !doc.s3Key.startsWith(kycKeyPrefix(owner.id)))) {
    return NextResponse.json({ error: 'Upload your PAN card and GST documents again in the Business and GST steps, then submit.' }, { status: 400 })
  }

  // A mistyped Delhivery token would otherwise only surface at the store's first shipment. Only a
  // positive refusal blocks the submit; if Delhivery cannot be reached the token is accepted, and
  // the owner can replace it from the dashboard.
  if (d.ownDelhivery && d.delhiveryToken && (await verifyDelhiveryToken(d.delhiveryToken.trim())) === 'invalid') {
    return NextResponse.json(
      { error: 'Delhivery did not accept this API token. Check it and try again.' },
      { status: 400 }
    )
  }

  // Same for a Shiprocket login: only a positive refusal blocks; an unreachable Shiprocket is accepted.
  if (d.ownShiprocket && d.shiprocketEmail && d.shiprocketPassword) {
    const check = await getProvider('shiprocket').verifyCredentials({ email: d.shiprocketEmail.trim(), password: d.shiprocketPassword })
    if (check === 'invalid') {
      return NextResponse.json({ error: 'Shiprocket did not accept this login. Use an API user created in Shiprocket and try again.' }, { status: 400 })
    }
  }

  // The server size the owner chose (when they may choose), else the plan's floor; Basic is one fixed
  // shape with only its database chosen (on the server or RDS). Always saved with its price: approval and
  // the dashboard read tenant_compute.price_inr_month.
  const plan = await planCompute(d.planSlug)
  if (!plan) return NextResponse.json({ error: await controllerApi('unknownPlan') }, { status: 400 })
  const compute: ComputeSpec =
    d.planSlug === 'basic'
      ? computeSpecEnabled() && d.compute?.db.mode === 'dedicated'
        ? { ...presetSpec('basic'), db: d.compute.db }
        : presetSpec('basic')
      : computeSpecEnabled() && d.compute
        ? d.compute
        : presetSpec(plan.minPreset ?? plan.defaultPreset ?? 'small')
  if (computeSpecEnabled()) {
    const q = await quoteForPlan(compute, plan, await getCatalog())
    if (!q.validation.ok) return NextResponse.json({ error: q.validation.errors[0] ?? 'Choose a server size.' }, { status: 400 })
    if (q.capacityError) return NextResponse.json({ error: q.capacityError, code: 'capacity' }, { status: 409 })
  } else {
    const capacityError = await dedicatedCapacityError(d.planSlug)
    if (capacityError) return NextResponse.json({ error: capacityError, code: 'capacity' }, { status: 409 })
  }

  // 1. Create tenant with status='pending_approval' (NOT provisioning yet). An upgrade keeps its
  //    tenant (and status); the application is tracked on store_request until the first payment.
  const result = upgrade
    ? await applyStoreUpgrade(upgrade.id, d).then(r =>
        r.ok ? { ok: true as const, tenantId: upgrade.id, slug: upgrade.slug } : r
      )
    : await createTenant({
    slug: d.slug,
    displayName: d.displayName,
    planSlug: d.planSlug,
    billingInterval: d.billingInterval,
    dailyPayout: d.dailyPayout,
    ownDelhivery: d.ownDelhivery,
    ownShiprocket: d.ownShiprocket,
    ownRazorpay: d.ownRazorpay,
    warehouse: d.warehouse,
    status: 'pending_approval',
    serviceTypes: ['store', ...d.extraServices],
    reclaimForOwnerId: owner.id,
  })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })

  // 2. Link owner → tenant.
  if (!upgrade) await linkOwnerTenant(owner.id, result.tenantId)
  // Messaging/Documents picked with the store wait for approval like any other request (docs/KYB.md); with no row
  // they counted as approved and worked while the KYC was still pending.
  if (!upgrade && d.extraServices.length) await requestServiceApproval(result.tenantId, d.extraServices)
  // The five region columns: India's defaults when no region came, so an Indian store is set as before.
  await saveSignupRegion(result.tenantId, d.region)
  await saveDesiredCompute(result.tenantId, compute)
  // Charged from the wallet only once the store is live; a failed save must not lose the application.
  await setRequestedAddons(result.tenantId, d.addons).catch(e => console.warn('[onboard] add-ons not saved', e?.message || e))

  // 2a. Provisioning names the owner admin and addresses the access certificate from owners.name.
  await updateOwnerName(owner.id, d.ownerName)

  // 2b. Own-Razorpay tenant: persist their collection creds, encrypted. This is the ONLY place the
  //     raw key_secret/webhook_secret is handled — it arrives over TLS and is encrypted immediately;
  //     it never entered the cleartext onboarding draft. key_id is public.
  if (d.ownRazorpay && d.razorpayKeyId && d.razorpayKeySecret) {
    await saveIntegrationCredential({
      tenantId: result.tenantId,
      provider: 'razorpay',
      label: 'Razorpay',
      configEnc: encryptToken(
        JSON.stringify({
          key_id: d.razorpayKeyId,
          key_secret: d.razorpayKeySecret,
          webhook_secret: d.razorpayWebhookSecret || undefined,
        })
      ),
      meta: { key_id: d.razorpayKeyId },
    })
  }

  // 2c. Own-Delhivery tenant: persist their Delhivery token, encrypted. Same handling as the Razorpay
  //     secret — arrives over TLS, encrypted immediately, never entered the cleartext draft. This is
  //     what resolveDelhiveryToken / hasOwnDelhiveryToken read (cfg.token), so shipments sign with it.
  if (d.ownDelhivery && d.delhiveryToken) {
    await saveIntegrationCredential({
      tenantId: result.tenantId,
      provider: 'delhivery',
      label: 'Delhivery',
      configEnc: encryptToken(JSON.stringify({ token: d.delhiveryToken.trim() })),
      meta: {},
    })
  }

  // 2d. Own-Shiprocket tenant: the API-user login, encrypted the way the dashboard saves it (resolveShiprocketAuth reads it).
  if (d.ownShiprocket && d.shiprocketEmail && d.shiprocketPassword) {
    const email = d.shiprocketEmail.trim()
    await saveIntegrationCredential({
      tenantId: result.tenantId,
      provider: 'shiprocket',
      label: 'Shiprocket',
      configEnc: encryptToken(JSON.stringify({ email, password: d.shiprocketPassword })),
      meta: { email },
    })
  }

  // 3. Save KYC details for admin review (an upgrade's auto-approved services KYC goes back to review).
  await saveKyc(result.tenantId, owner.id, {
    gst_number: (d.gstRegistered && d.gstNumber) || null,
    gst_cert_s3_key: gstCert?.s3Key ?? null,
    pan: d.pan,
    business_name: d.businessName,
    business_type: kycBusinessType(d.entityType),
    business_address: d.businessAddress,
    product_categories: d.productCategories ?? null,
    mobile: d.mobile ?? null,
    logo_s3_key: d.logoS3Key ?? null,
    seal_s3_key: d.sealS3Key ?? null,
    warehouse: d.warehouse ?? (await getDraft(owner.id))?.data?.wh ?? null,
    store_profile: storeProfile(d),
    legals_accepted: !!d.legalsAccepted,
    review_again: !!upgrade,
  })

  // 3a. KYB: the structured answers and the documents, then their automatic checks against the saved record once the
  //     response is sent. A failed save must not lose the application: the draft keeps them, and the console asks again.
  try {
    await saveKybProfile(result.tenantId, owner.id, {
      legalName: d.businessName,
      tradeName: d.tradeName || null,
      entityType: d.entityType,
      addressLine: d.addressLine,
      city: d.city,
      state: d.state,
      pincode: d.pincode,
      authorizedName: d.authorizedName,
      authorizedDesignation: d.authorizedDesignation,
      pan: d.pan,
      gstRegistered: d.gstRegistered,
      gstin: d.gstRegistered ? d.gstNumber : null,
      gstExemptReason: d.gstRegistered ? null : (d.gstExemptReason ?? null),
      gstExemptNote: d.gstRegistered ? null : d.gstExemptNote || null,
    })
    // A document already on file (a services workspace adding a store) keeps its review and check.
    const onFile = new Map((await listKybDocuments(result.tenantId)).map(r => [r.doc_type, r.s3_key]))
    for (const [docType, doc] of kybDocs) {
      if (onFile.get(docType) !== doc.s3Key) {
        // The PAN card and GST certificate carry the PAN and GSTIN given, as the console's uploads do.
        const number = docType === 'pan_card' ? d.pan : docType === 'gst_cert' ? d.gstNumber : doc.number ? formatDocNumber(docType, doc.number) : null
        await upsertKybDocument(result.tenantId, owner.id, { docType, number, expiresOn: doc.expiresOn || null, s3Key: doc.s3Key, fileName: doc.fileName ?? null })
        if (docType === 'gst_cert') await setGstCertKey(result.tenantId, doc.s3Key)
      }
      if (doc.ownerNote) await setOwnerNote(result.tenantId, docType, doc.ownerNote)
    }
    // Fresh uploads have no check yet, so every one not approved is checked (queueRecheck's default skips them).
    const job = await queueRecheck(result.tenantId, { all: true })
    if (job.count) after(job.run)
  } catch (e) {
    console.error('[onboard] KYB not saved', (e as Error)?.message || e)
  }

  // 3b. The licences, for review with the KYC. A failed save must not lose the application: the draft keeps them.
  await saveComplianceDocuments(
    result.tenantId,
    owner.id,
    licences.map(l => ({
      docType: l.doc,
      category: l.category,
      number: cleanDocNumber(l.upload!.number ?? '') || null,
      expiresOn: l.upload!.expiresOn || null,
      s3Key: l.upload!.s3Key,
      fileName: l.upload!.fileName ?? null,
    }))
  ).catch(e => console.error('[onboard] licences not saved', e?.message || e))

  // 3c. The domain the owner chose: bought from the wallet once the store is approved. Never blocks the application.
  let domainError: string | undefined
  if (d.domain) {
    const r = await requestDomain({ tenantId: result.tenantId, domain: d.domain.name, contact: d.domain.contact }).catch(e => ({ ok: false as const, error: String(e?.message || e) }))
    if (!r.ok) domainError = r.error
  }

  // 4. Persist restore intent (if any) into the draft, then mark submitted. The
  //    provision step reads this to decide whether to restore the owner's prior backup.
  // An upgrade's warehouse lives on the draft too: approval reads it for the Route linked account.
  // `restore` names one of the owner's archives and the items to bring back; it is checked against
  // that archive (owner, expiry, what it kept) when provisioning reads it.
  const restore = d.restore && (d.restore.database || d.restore.media || d.restore.config) ? d.restore : null
  {
    // Always rewritten: a restore choice left on the draft by an earlier application must not apply to this one.
    const { restore: _oldRestore, restorePreviousData: _oldFlag, ...existing } = ((await getDraft(owner.id))?.data ?? {}) as Record<string, any>
    await saveDraft(owner.id, REVIEW_STEP, {
      ...existing,
      stepId: 'review',
      ...(d.restorePreviousData ? { restorePreviousData: true } : {}),
      ...(restore ? { restore } : {}),
      ...(upgrade && d.warehouse ? { wh: { ...existing.wh, ...d.warehouse } } : {}),
    })
  }
  await markDraftSubmitted(owner.id)

  // 5. Notify owner + platform admin.
  sendKycSubmittedEmail({ email: owner.email, name: d.ownerName }).catch(() => {})

  return NextResponse.json({
    ok: true,
    tenantId: result.tenantId,
    slug: result.slug,
    status: 'pending_approval',
    ...(domainError ? { domainError } : {}),
  })
}

/** The Store step's site details as tenant_kyc.store_profile keeps them (the schema checked each); null when none. */
function storeProfile(d: Pick<z.infer<typeof OnboardSchema>, 'tagline' | 'about' | 'contact' | 'socials'>) {
  const c = d.contact ?? {}
  const socials = cleanSocials(d.socials)
  const profile = Object.fromEntries(
    Object.entries({
      tagline: d.tagline,
      about: d.about,
      phone: c.phone,
      whatsapp: whatsappDigits(c.whatsapp) || undefined,
      email: c.email,
      address: c.address,
      city: c.city,
      state: c.state,
      pincode: c.pincode,
    }).filter(([, v]) => !!v)
  ) as Record<string, string>
  return Object.keys(socials).length ? { ...profile, socials } : Object.keys(profile).length ? profile : null
}
