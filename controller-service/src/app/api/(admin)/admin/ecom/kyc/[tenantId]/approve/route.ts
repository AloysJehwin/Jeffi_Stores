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
  setPaymentRequired,
} from '@/lib/tenant-registry'
import { currentSubscription, startStoreSubscription } from '@controller/lib/billing/subscription'
import { setUpPayoutAccount } from '@controller/lib/payments/payout-setup'
import { sendKycApprovedEmail, sendServicesReviewedEmail, type AddonBackWords, type FirstPaymentWords } from '@/lib/shared/ecom-emails'
import { ADDON_INFO } from '@/lib/billing/addons'
import { checkoutAddonBacks } from '@controller/lib/billing/coupon-preview'
import { hasService, reviewServiceApproval, controlPlanePool } from '@/lib/tenant-registry'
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
    // Services switch on only once their KYB is complete (infra/docs/KYB.md).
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

  // 1. The Razorpay Route account its takings are paid out to, with its stakeholder and bank. Never blocks the approval:
  // what failed is recorded, alerted, and can be set up again from the store's billing page.
  const linkedAccountId = abroad ? tenant.razorpay_linked_account_id ?? null : (await setUpPayoutAccount(tenant, kyc, owner)).linkedAccountId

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
    const coupon: [(FirstPaymentWords | null)?, AddonBackWords[]?] = backs.length ? [firstWords, backs] : firstWords ? [firstWords] : []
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
