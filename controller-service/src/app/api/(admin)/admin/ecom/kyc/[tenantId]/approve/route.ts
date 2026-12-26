import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import {
  approveKyc,
  getTenant,
  listPlans,
  getKyc,
  getOwnerById,
  getDraft,
  saveLinkedAccountId,
  getOwnerBankAccount,
  getOwnerBankWithRoute,
  persistLinkedAccountToOwnerBank,
  setPaymentRequired,
} from '@/lib/tenant-registry'
import { currentSubscription, startStoreSubscription } from '@controller/lib/billing/subscription'
import {
  createLinkedAccount,
  createRouteStakeholder,
  configureRouteSettlement,
  mapBusinessType,
  inferProfileCategory,
  normalizeIndianPhone,
  isValidCompanyPan,
} from '@/lib/payments/razorpay-route'
import { sendKycApprovedEmail, sendServicesReviewedEmail, type AddonBackWords, type FirstPaymentWords } from '@/lib/shared/ecom-emails'
import { ADDON_INFO } from '@/lib/billing/addons'
import { checkoutAddonBacks } from '@controller/lib/billing/coupon-preview'
import { hasService, reviewServiceApproval, controlPlanePool } from '@/lib/tenant-registry'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { tenantCapacityError } from '@controller/lib/k8s/capacity'
import { startStore } from '@controller/lib/provisioning/start-store'
import { approveComplianceDocuments } from '@controller/lib/catalog/compliance-docs'
import { listServiceApprovals } from '@/lib/tenant-registry'
import { kybGate } from '@controller/lib/kyb/gate'
import { intlBillingEnabled } from '@controller/lib/region/intl-billing'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { isIndiaStore } from '@/lib/region/country-policy'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Where an application can be approved: in review, or again when its payment link failed.
const WAITING = ['pending_approval', 'awaiting_payment']

export async function POST(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  // The administrator's choice for this store. Mandatory (the default in India): a Razorpay subscription, and its
  // first charge (webhook) starts the build. Optional: approval starts the build, no checkout.
  const body = await request.json().catch(() => null)
  if (body?.paymentRequired !== undefined && typeof body.paymentRequired !== 'boolean') {
    return NextResponse.json({ error: 'paymentRequired must be true or false' }, { status: 400 })
  }

  const { tenantId } = await params
  const tenant = await getTenant(tenantId)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })

  const kyc = await getKyc(tenantId)
  if (!kyc) return NextResponse.json({ error: 'KYC record not found' }, { status: 404 })

  const owner = await getOwnerById(kyc.owner_id)
  if (!owner) return NextResponse.json({ error: 'Owner not found' }, { status: 404 })

  // API-only workspace (Messaging/Documents): approve KYC + its pending services; no plan, no payment.
  // One applying for a store (store_request) goes through the store path below instead.
  if (!hasService(tenant, 'store') && !tenant.store_request) {
    // Services switch on only once their KYB is complete (docs/KYB.md).
    const pending = (await listServiceApprovals(tenantId)).filter(a => a.status === 'pending').map(a => a.service)
    const gate = await kybGate(tenant, kyc.owner_id, pending)
    if (!gate.ok && body?.force !== true) return NextResponse.json({ error: gate.message, missing: gate.missing, canForce: true }, { status: 409 })
    await controlPlanePool().query(`UPDATE tenant_kyc SET status='approved', reviewed_at=now(), reviewed_by=$2 WHERE tenant_id=$1`, [tenantId, admin.email ?? 'admin'])
    const approved = await reviewServiceApproval(tenantId, 'all-pending', 'approved', admin.email ?? 'admin')
    if (approved.length) sendServicesReviewedEmail({ email: owner.email, name: owner.name }, tenant.display_name, approved, 'approved').catch(() => {})
    return NextResponse.json({ ok: true, services: approved })
  }

  // Approved from a page opened before the store moved on, a live store would go back to setup. A rejected one can
  // still be approved once corrected.
  const waiting = tenant.store_request ? WAITING.includes(tenant.store_request) : [...WAITING, 'rejected'].includes(tenant.status)
  if (!waiting) return NextResponse.json({ error: "This store isn't waiting for approval any more. Refresh the page." }, { status: 409 })

  // Outside India (lib/kyb/intl.ts): no Razorpay Route account, payouts there being manual, and payment Optional unless
  // the administrator chose Mandatory, which needs cards from abroad to be on.
  const region = await readTenantRegion(tenantId).catch(() => null)
  const abroad = !!region && !isIndiaStore(region)
  const paymentRequired = body?.paymentRequired === undefined ? !abroad : body.paymentRequired !== false
  if (abroad && paymentRequired && !(await intlBillingEnabled())) return NextResponse.json({ error: await controllerApi('mandatoryAbroad') }, { status: 409 })

  // A store needs its KYB complete; `force` approves an application sent before the wizard asked for all of it.
  const storeGate = await kybGate(tenant, kyc.owner_id, ['store'])
  if (!storeGate.ok && body?.force !== true) return NextResponse.json({ error: storeGate.message, missing: storeGate.missing, canForce: true }, { status: 409 })

  // Don't start billing a plan we can't build yet.
  const capacityError = await tenantCapacityError(tenantId, tenant.plan)
  if (capacityError) {
    return NextResponse.json(
      {
        error: `Cannot approve yet: no EC2 capacity for this store's own servers. Move it to a smaller size or raise the vCPU quota.`,
      },
      { status: 409 }
    )
  }

  // Approve KYC (the store moves to awaiting_payment) and record the payment choice with it.
  await approveKyc(tenantId, admin.email ?? 'admin')
  await setPaymentRequired(tenantId, paymentRequired)
  // The licences were reviewed with it.
  await approveComplianceDocuments(tenantId, admin.email ?? 'admin').catch(e => console.warn('[kyc] licences not marked approved', e?.message || e))

  // 1. Create Razorpay Route linked account for POBO transfers.
  // Only create if not already exists (idempotent — admin can retry). A returning owner whose
  // previous store was purged keeps their acc_xxx on the owner-scoped bank row (the tenant row
  // is gone) — reuse it rather than asking Razorpay for a second account on the same email,
  // which it refuses ("Merchant email already exists for account - acc_xxx").
  let linkedAccountId = tenant.razorpay_linked_account_id ?? null
  if (!linkedAccountId && !abroad) {
    const survivor = await getOwnerBankWithRoute(kyc.owner_id).catch(() => null)
    if (survivor?.linkedAccountId) {
      linkedAccountId = survivor.linkedAccountId
      await saveLinkedAccountId(tenantId, linkedAccountId).catch(() => {})
      await persistLinkedAccountToOwnerBank(kyc.owner_id, linkedAccountId).catch(() => {})
    }
  }
  if (!linkedAccountId && !abroad) {
    try {
      // The owner phone for the Route account comes from the onboarding warehouse config
      // (wh.sellerPhone) — the only phone collected during onboarding. Normalize it to the
      // 10-digit form Razorpay requires; skip linked-account creation (non-fatal) if there's
      // no valid phone rather than sending a bad value that Razorpay rejects.
      const draft = await getDraft(kyc.owner_id).catch(() => null)
      const ownerPhone = normalizeIndianPhone((draft?.data as any)?.wh?.sellerPhone)
      if (!ownerPhone) {
        throw new Error('no valid owner phone (wh.sellerPhone) for linked account')
      }
      const { category, subcategory } = inferProfileCategory(kyc.product_categories)
      const addressParts = (kyc.business_address ?? '').split(',').map(s => s.trim())
      // Razorpay rejects a non-numeric postal code outright, which aborts linked-account
      // creation — and with it the stakeholder and the settlement bank, so no account number
      // ever reaches Route. The previous expression took the last comma-separated fragment and
      // stripped non-digits, then guarded with `??`, which does not catch the empty string that
      // produces. An address with no digits (or no commas) therefore sent postalCode: "".
      //
      // The onboarding draft already carries a real pincode the owner entered and we validated,
      // so prefer it; otherwise look for a 6-digit PIN anywhere in the address.
      const draftPin = String((draft?.data as any)?.wh?.originPincode ?? '').replace(/\D/g, '')
      const addressPin = (kyc.business_address ?? '').match(/\b(\d{6})\b/)?.[1]
      const postalCode = /^\d{6}$/.test(draftPin) ? draftPin : addressPin || ''
      if (!postalCode) {
        throw new Error(
          'no usable 6-digit postal code — checked the onboarding draft (wh.originPincode) and the KYC business address'
        )
      }

      // Razorpay validates the state name. It used to be taken positionally from the free-text
      // business address (`addressParts[length - 2]`), which yields 'IN' for an address with no
      // commas — rejected with "State name entered is incorrect". Derive it from the pincode,
      // the only structured location we hold, and fail with something actionable when the
      // prefix is one of the ambiguous ranges rather than guessing.
      const state = stateFromPincode(postalCode)
      if (!state) {
        throw new Error(
          `cannot determine the state from pincode ${postalCode} — its postal circle spans more than one state, so it must be set on the KYC record`
        )
      }
      const businessType = mapBusinessType(kyc.business_type ?? 'other')

      // Omitted rather than fatal, but the operator should know KYC is incomplete at Razorpay:
      // a PAN whose holder character disagrees with the business type is usually a data-entry
      // mistake (an individual PAN entered for a partnership, say), not a missing document.
      if (kyc.pan && !isValidCompanyPan(kyc.pan, businessType)) {
        process.stderr.write(
          `[route] company PAN not registered for ${tenantId}: PAN holder type '${kyc.pan.trim().toUpperCase()[3]}' ` +
            `does not match business type ${businessType} — add it from the Razorpay dashboard\n`
        )
      }

      linkedAccountId = await createLinkedAccount({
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
        streetAddress: addressParts[0] ?? '',
        city: addressParts[addressParts.length - 3] ?? 'India',
        state,
        postalCode,
      })
      await saveLinkedAccountId(tenantId, linkedAccountId)
      // Copy it onto the owner-scoped bank row immediately, not only at purge. Razorpay enforces
      // one linked account per merchant email, so if this tenant is later suspended/rolled back
      // (its tenants.razorpay_linked_account_id no longer readable as 'active') and re-provisioned,
      // the survivor row is the only place the acc_xxx persists — without it the retry hits
      // "Merchant email already exists for account - acc_xxx" and cannot recover.
      await persistLinkedAccountToOwnerBank(kyc.owner_id, linkedAccountId).catch(() => {})

      // Attach a stakeholder + settlement bank so payouts can settle. Both are
      // non-fatal: needs LIVE Razorpay keys to fully succeed and must not block go-live.
      try {
        await createRouteStakeholder(linkedAccountId, {
          name: kyc.business_name ?? owner.name ?? owner.email,
          email: owner.email,
          pan: kyc.pan ?? undefined,
        })
      } catch (sErr: any) {
        process.stderr.write(
          `[route] stakeholder creation failed for ${tenantId}: ${sErr?.error?.description ?? sErr?.message}\n`
        )
      }
      const bank = await getOwnerBankAccount(kyc.owner_id).catch(() => null)
      if (bank) {
        const settlement = await configureRouteSettlement(linkedAccountId, {
          accountNumber: bank.account_number,
          ifsc: bank.ifsc,
          beneficiaryName: bank.verified_name ?? bank.holder_name,
        })
        if (!settlement.ok) {
          process.stderr.write(`[route] settlement config failed for ${tenantId}: ${settlement.error}\n`)
        }
      } else {
        process.stderr.write(`[route] no bank account on file for owner ${kyc.owner_id} — settlement not configured\n`)
      }
    } catch (err: any) {
      // Non-fatal — subscription + provisioning proceed — but this is the step that makes a
      // store able to receive money, so it must not fail into a log line nobody reads. That is
      // how "The postal code must be an integer" sat unnoticed while the store went live with
      // no linked account, no stakeholder and no settlement bank in Route.
      const reason = err?.error?.description ?? err?.message ?? 'unknown error'
      process.stderr.write(`[route] linked account creation failed for ${tenantId}: ${reason}\n`)
      // Persist it: stderr does not survive the next deploy, and this failure was diagnosed
      // days later only by reconstructing the payload by hand.
      try {
        const { recordTenantStepEvent } = await import('@/lib/tenant-registry')
        await recordTenantStepEvent(tenantId, 'razorpay_linked_account', 'error', reason, {
          code: err?.error?.code ?? null,
          field: err?.error?.field ?? null,
          step: err?.error?.step ?? null,
          businessType: kyc.business_type ?? null,
        })
      } catch {
        /* never mask the original failure */
      }
      try {
        const { alertProvisioningFailure } = await import('@controller/lib/provisioning/alerts')
        await alertProvisioningFailure(tenant.slug, 'razorpay_linked_account', reason, tenantId)
      } catch {
        /* alerting must never mask the original failure */
      }
    }
  }

  // Optional: start the build now. Mandatory: the subscription below, whose first charge starts it.
  if (!paymentRequired) {
    await startStore({ id: tenantId, store_request: tenant.store_request ? 'awaiting_payment' : null })
    sendKycApprovedEmail(
      { email: owner.email, name: owner.name },
      { display_name: tenant.display_name, slug: tenant.slug },
      null
    ).catch(() => {})
    return NextResponse.json({ ok: true, paymentRequired, provisioningStarted: true, linkedAccountId })
  }

  // 2. Start the workspace's subscription and return its checkout URL.
  // No fallback to another plan: charging a different plan than the owner chose is worse than failing.
  const plans = await listPlans()
  const plan = plans.find(p => p.slug === tenant.plan)
  if (!plan) {
    return NextResponse.json(
      { ok: false, kycApproved: true, paymentRequired, linkedAccountId, error: `Plan '${tenant.plan ?? 'none'}' is not an active store plan — set the store's plan, then approve again` },
      { status: 409 }
    )
  }
  // Price was computed and saved onto tenant_compute by onboard/submit; the subscription charges that total.
  const priceRow = await controlPlanePool().query<{ price: number | null }>(
    `SELECT price_inr_month::int AS price FROM tenant_compute WHERE tenant_id = $1`, [tenantId]
  )
  const priceInrMonth = Number(priceRow.rows[0]?.price ?? plan.monthly_price_inr ?? 0)
  if (!(priceInrMonth > 0)) {
    return NextResponse.json({ ok: false, kycApproved: true, paymentRequired, linkedAccountId, error: 'No subscription price on tenant_compute.price_inr_month' }, { status: 500 })
  }

  try {
    // The workspace's subscription (lib/billing): the plan plus the add-ons picked at signup, one checkout.
    const r = await startStoreSubscription(tenantId, { email: owner.email, name: owner.name }, priceInrMonth)
    // Approved again with the checkout still open: the same link.
    const current = await currentSubscription(tenantId).catch(() => null)
    const shortUrl = r.status === 'checkout' ? r.checkoutUrl : current?.checkoutUrl ?? null
    if (!shortUrl) throw new Error(`nothing to subscribe to (${r.status})`)
    // A plan coupon's months paid at once: the mail says what the first payment covers, and which add-ons come back.
    const first = current?.coupon?.first
    const firstWords: FirstPaymentWords | null = current && first ? { code: first.code, months: first.months, firstPaise: first.paise, thenPaise: current.amountPaise, yearly: current.interval === 'yearly', startsAt: current.startAt } : null
    const backs: AddonBackWords[] = (current ? await checkoutAddonBacks(tenantId).catch(() => []) : []).map(b => ({ addon: ADDON_INFO[b.id].name, code: b.code, months: b.months, backPaise: b.backPaise, yearly: b.yearly }))
    const coupon: [FirstPaymentWords | null, AddonBackWords[]] | [FirstPaymentWords] | [] = backs.length ? [firstWords, backs] : firstWords ? [firstWords] : []
    sendKycApprovedEmail(
      { email: owner.email, name: owner.name },
      { display_name: tenant.display_name, slug: tenant.slug },
      shortUrl,
      ...coupon
    ).catch(() => {})
    return NextResponse.json({ ok: true, paymentRequired, checkoutUrl: shortUrl, linkedAccountId })
  } catch (err: any) {
    return NextResponse.json(
      {
        ok: false,
        kycApproved: true,
        paymentRequired,
        linkedAccountId,
        error: `KYC approved but Razorpay subscription failed: ${err?.message ?? err}`,
      },
      { status: 500 }
    )
  }
}
