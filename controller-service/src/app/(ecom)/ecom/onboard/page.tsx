import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { listPlans, getOwnerTenants, getDraft, hasService, reopenDraft, restartDraft, getOwnerBankAccount, controlPlanePool } from '@/lib/tenant-registry'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import OnboardEntry from './OnboardEntry'
import OnboardWizard from './OnboardWizard'
import PaymentTrigger from './PaymentTrigger'
import OnboardShell from './OnboardShell'
import PageHeader from '../dashboard/_components/PageHeader'
import { Card, Row } from '../dashboard/_components/Card'
import SetupProgress from '../dashboard/_components/SetupProgress'
import StoreClosed, { outcomeHeading } from '../dashboard/_components/StoreClosed'
import { loadSetupOutcome } from '@/lib/tenant-registry/provisioning'
import { statusSteps, REVIEW_STEP, FINAL_STEP } from './steps'
import { Badge, primaryBtn, secondaryBtn } from './ui'
import { startStoreIfReady } from '@controller/lib/provisioning/start-store'
import { computeSpecEnabled } from '@controller/lib/compute/catalog'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { addonPrices, getRequestedAddons } from '@/lib/billing/requested-addons'
import { ADDON_INFO, type AddonId } from '@/lib/billing/addons'
import { paymentRequired } from '@/lib/billing/payment-required'
import { centralRazorpay } from '@/lib/integrations/central'
import { getKybRecord, listKybDocuments, type KybDocRow } from '@controller/lib/kyb/store'
import type { KybUpload } from './kyb'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Launch your store' }

/** A plan + interval carried from the pricing page, kept only when it names an active store plan. */
function pickedPlan(
  plans: { slug: string }[],
  q: { plan?: string; interval?: string }
): { planSlug: string; interval: 'monthly' | 'yearly' } | null {
  if (!q.plan || !plans.some(p => p.slug === q.plan)) return null
  return { planSlug: q.plan, interval: q.interval === 'yearly' ? 'yearly' : 'monthly' }
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

/** After submit: the console shell with the store's name in the rail and the steps so far. */
function StatusLayout({
  owner,
  tenant,
  currentStep,
  payment = true,
  children,
}: {
  owner: { email: string; name: string | null }
  tenant: { slug: string; display_name: string }
  currentStep: number
  /** The last step: checkout (Mandatory, and assumed before approval) or the build (Optional). */
  payment?: boolean
  children: React.ReactNode
}) {
  return (
    <OnboardShell
      owner={owner}
      heading={tenant.display_name}
      subheading={`${tenant.slug}.jeffistores.in`}
      steps={statusSteps(payment)}
      current={currentStep}
    >
      <div className="w-full">{children}</div>
    </OnboardShell>
  )
}

export default async function OnboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; plan?: string; interval?: string; again?: string }>
}) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const h = await headers()
  const signals = {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  }
  const owner = await resolveOwnerSession(sid, signals as any).catch(() => null)
  if (!owner) redirect('/signup')
  const who = { email: owner.email, name: owner.name }

  // A terminated (deprovisioned) store does not hold its owner here: they may apply again, and the
  // wizard offers what the deprovision kept for them.
  const all = await getOwnerTenants(owner.id)
  const existing = all.filter(t => t.status !== 'terminated')
  if (existing.length > 0) {
    const t = existing[0]
    if (!hasService(t, 'store') && !t.store_request) {
      const q = await searchParams
      if (q.mode !== 'add-store') redirect('/dashboard')
      return <UpgradeWizard ownerId={owner.id} owner={who} tenant={t} query={q} />
    }
    if (t.status === 'active') redirect('/dashboard')

    // Subscription just went active (first charge landed via webhook before the engine kicked off).
    if (t.status === 'awaiting_payment' && t.subscription_status === 'active') {
      if (await startStoreIfReady(t.id)) redirect('/onboard')
    }

    // Approved + awaiting payment → show the payment link (owner completes the subscription here).
    if (t.status === 'awaiting_payment' && t.razorpay_subscription_id) {
      return (
        <StatusLayout owner={who} tenant={t} currentStep={FINAL_STEP}>
          <PaymentTrigger
            subscriptionId={t.razorpay_subscription_id}
            checkoutUrl={t.razorpay_checkout_url}
            slug={t.slug}
            displayName={t.display_name}
            ownerEmail={owner.email}
            ownerName={owner.name}
            planName={t.plan ?? 'Basic'}
            plan={{ slug: t.plan ?? 'basic', monthlyPrice: t.monthly_price_inr, interval: t.billing_interval }}
            razorpayKeyId={(await centralRazorpay().catch(() => null))?.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? ''}
            upiAutopay={await getFeatureFlags().then(f => (f as { upiEnabled?: boolean }).upiEnabled === true, () => false)}
          />
        </StatusLayout>
      )
    }

    // Approved but the Razorpay subscription/checkout link isn't ready yet.
    if (t.status === 'awaiting_payment') {
      return (
        <StatusLayout owner={who} tenant={t} currentStep={FINAL_STEP} payment={paymentRequired(t)}>
          <PageHeader eyebrow="Store application" title="Approved" actions={<Badge tone="sage">Approved</Badge>} />
          <Card>
            <p className="text-sm text-foreground-secondary">
              {paymentRequired(t)
                ? 'Payment link is being generated — please refresh in a moment.'
                : 'Approved — your store setup is starting. Please refresh in a moment.'}
            </p>
            <a href="/onboard" className={`${secondaryBtn} mt-4 w-full sm:w-auto`}>
              Refresh
            </a>
          </Card>
        </StatusLayout>
      )
    }

    // Paid (Mandatory) or approved (Optional) → the engine is building infra. Show a setting-up state (no payment link).
    if (t.status === 'provisioning') {
      return (
        <StatusLayout owner={who} tenant={t} currentStep={FINAL_STEP} payment={paymentRequired(t)}>
          <PageHeader eyebrow="Store application" title="Setting up your store" actions={<Badge tone="peach">Setting up</Badge>} />
          <Card>
            <div className="flex items-start gap-3 text-sm text-foreground-secondary">
              <span className="mt-0.5 w-4 h-4 shrink-0 border-2 border-[var(--console-terracotta)] border-t-transparent rounded-full animate-spin" />
              <p className="min-w-0 break-words">
                {paymentRequired(t) ? 'Payment confirmed' : 'Approved'} — we&apos;re setting up{' '}
                <span className="font-semibold text-foreground">{t.slug}.jeffistores.in</span>. This takes a few minutes;
                you&apos;ll be emailed when it&apos;s live.
              </p>
            </div>
            <div className="mt-5 border-t border-border-default pt-4">
              <SetupProgress tenantId={t.id} slug={t.slug} />
            </div>
            <a href="/dashboard" className={`${primaryBtn} mt-5 w-full sm:w-auto`}>
              Go to dashboard →
            </a>
          </Card>
        </StatusLayout>
      )
    }

    if (t.status === 'rejected') {
      return (
        <StatusLayout owner={who} tenant={t} currentStep={REVIEW_STEP}>
          <PageHeader eyebrow="Store application" title="Application rejected" actions={<Badge tone="red">Rejected</Badge>} />
          <Card>
            <p className="text-sm text-foreground-secondary">
              Your licences, certificates or business details could not be verified. Please contact support.
            </p>
            <a href="mailto:support@jeffistores.in" className={`${primaryBtn} mt-5 w-full sm:w-auto`}>
              Contact support
            </a>
          </Card>
        </StatusLayout>
      )
    }

    // pending_approval — under review
    const [allPlans, priceRow, requested, prices] = await Promise.all([
      listPlans('any', { cached: true }),
      controlPlanePool()
        .query<{ price: string | null }>(`SELECT price_inr_month AS price FROM tenant_compute WHERE tenant_id = $1`, [t.id])
        .catch(() => ({ rows: [] as { price: string | null }[] })),
      getRequestedAddons(t.id).catch(() => [] as AddonId[]),
      addonPrices().catch(() => []),
    ])
    const planName = allPlans.find(p => p.slug === t.plan)?.name ?? t.plan
    const priceMonth = priceRow.rows[0]?.price == null ? null : Number(priceRow.rows[0].price)
    const yearly = t.billing_interval === 'yearly'
    return (
      <StatusLayout owner={who} tenant={t} currentStep={REVIEW_STEP}>
        <PageHeader
          eyebrow="Store application"
          title="Under review"
          description="This usually takes 1–2 business days. You’ll receive an email once approved."
          actions={<Badge tone="peach">Under review</Badge>}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Application">
            <div className="space-y-2.5">
              <Row label="Store" value={t.display_name} />
              <Row label="Subdomain" mono value={`${t.slug}.jeffistores.in`} />
              {planName && <Row label="Plan" value={planName} />}
              {planName && priceMonth != null && (
                <Row label="Price" value={`${yearly ? `${inr(priceMonth * 10)}/yr` : `${inr(priceMonth)}/mo`} incl. GST`} />
              )}
              {requested.length > 0 && (
                <Row
                  label="Add-ons"
                  value={`${requested
                    .map(id => {
                      const p = prices.find(x => x.id === id)
                      return p ? `${ADDON_INFO[id].name} (${inr(p.priceInr)}/mo)` : ADDON_INFO[id].name
                    })
                    .join(', ')} — from your wallet once the store is live`}
                />
              )}
            </div>
          </Card>
          <Card title="What happens next">
            <p className="text-sm text-foreground-secondary break-words">
              We&apos;re verifying your licences and certificates for <span className="font-semibold text-foreground">{t.display_name}</span>.{' '}
              Once approved, you&apos;ll complete payment and your store goes live.
            </p>
          </Card>
        </div>
      </StatusLayout>
    )
  }

  const [plans, draft, query, addons] = await Promise.all([listPlans('store', { cached: true }), getDraft(owner.id), searchParams, addonPrices().catch(() => [])])

  // The store the last application made was stopped or closed: say so, and what comes next, until they start again.
  const last = all[0]
  if (last && draft?.status === 'submitted' && query.again !== '1') {
    const outcome = await loadSetupOutcome(last, owner.id, all).catch(() => null)
    if (outcome) {
      const h = outcomeHeading(outcome)
      return (
        <StatusLayout owner={who} tenant={last} currentStep={FINAL_STEP} payment={paymentRequired(last)}>
          <PageHeader eyebrow="Store application" title={h.title} actions={<Badge tone={h.tone}>{h.badge}</Badge>} />
          <Card>
            <StoreClosed outcome={outcome} slug={last.slug} heading={false} />
          </Card>
        </StatusLayout>
      )
    }
  }

  // A submitted draft belongs to a store that already exists. Replaying it whole put the
  // PREVIOUS store's name, slug and plan into the form for a second store, with nothing to
  // say they were stale. Only what belongs to the owner rather than the store carries over:
  // their legal entity (its KYB answers and documents), warehouse and bank. An in-progress draft is resumed as before.
  const submitted = draft?.status === 'submitted'
  const carried = submitted ? pick(draft!.data ?? {}, OWNER_KEYS) : (draft?.data ?? {})

  // A plan picked on the pricing page starts the wizard on it, unless a draft is already in progress.
  const picked = !draft || submitted ? pickedPlan(plans, query) : null
  const initialDraft = draft
    ? { current_step: submitted ? 0 : draft.current_step, data: picked ? { ...carried, ...picked } : carried }
    : picked
      ? { current_step: 0, data: picked }
      : null
  // The new application gets an editable draft: autosave skips a submitted one, so the KYB checks read the previous
  // application's answers and submit couldn't record a restore choice.
  if (submitted && initialDraft) await restartDraft(owner.id, initialDraft.data)

  return (
    <OnboardEntry
      owner={who}
      plans={plans}
      addons={addons}
      computeEnabled={computeSpecEnabled()}
      initialDraft={initialDraft}
      reusingPreviousDetails={submitted}
      ownerName={owner.name}
    />
  )
}

/** What a new application takes from a submitted draft: what belongs to the owner, not to the previous store. */
const OWNER_KEYS = [
  'bizName', 'bizType', 'pan', 'bizAddress', 'gstNumber', 'gstS3Key', 'gstFilename', 'wh', 'bank', 'bankVerified', 'mobile', 'ownerName',
  'entityType', 'tradeName', 'addrLine', 'addrCity', 'addrState', 'addrPin', 'signatoryName', 'signatoryDesignation',
  'gstRegistered', 'gstExemptReason', 'gstExemptNote', 'regDocType', 'kybDocs',
]
const pick = (data: Record<string, any>, keys: string[]) => Object.fromEntries(keys.filter(k => k in data).map(k => [k, data[k]]))

/** A KYB document already on the store's record, as the wizard shows it: its file, check and review. */
const onFileUpload = (r: KybDocRow): KybUpload => ({
  s3Key: r.s3_key,
  fileName: r.file_name ?? '',
  ...(r.doc_number ? { number: r.doc_number } : {}),
  ...(r.expires_on ? { expiresOn: r.expires_on } : {}),
  ...(r.analysis ? { analysis: r.analysis } : {}),
  ...(r.owner_note ? { ack: true, note: r.owner_note } : {}),
  status: r.status,
})

// A services workspace applying for a store: the full wizard on its existing tenant, prefilled
// with the business (KYB answers and documents) and bank details already on file.
async function UpgradeWizard({
  ownerId,
  owner,
  tenant,
  query,
}: {
  ownerId: string
  owner: { email: string; name: string | null }
  tenant: { id: string; slug: string; display_name: string }
  /** A plan picked before arriving (the Showcase page's upgrade offer) wins over the draft's. */
  query: { plan?: string; interval?: string }
}) {
  const ownerName = owner.name
  const draft = await getDraft(ownerId)
  const reopened = draft?.status === 'submitted'
  if (reopened) await reopenDraft(ownerId)
  const [allPlans, kyc, kybDocs, bank, addons] = await Promise.all([
    listPlans('store', { cached: true }),
    getKybRecord(tenant.id),
    listKybDocuments(tenant.id).catch(() => [] as KybDocRow[]),
    getOwnerBankAccount(ownerId).catch(() => null),
    addonPrices().catch(() => []),
  ])
  const plans = allPlans.filter(p => p.slug !== 'services')
  const picked = pickedPlan(plans, query)
  const saved = draft?.data ?? {}
  const bankOk = bank?.verification_status === 'verified' || bank?.verification_status === 'unverified'
  const data: Record<string, any> = {
    ...saved,
    planSlug: picked?.planSlug ?? (plans.some(p => p.slug === saved.planSlug) ? saved.planSlug : plans[0]?.slug),
    ...(picked ? { interval: picked.interval } : {}),
    displayName: saved.displayName || tenant.display_name,
    slug: tenant.slug,
    bizName: saved.bizName || kyc?.business_name || '',
    bizType: saved.bizType || kyc?.business_type || '',
    pan: saved.pan || kyc?.pan || '',
    bizAddress: saved.bizAddress || kyc?.business_address || '',
    gstNumber: saved.gstNumber || kyc?.gst_number || '',
    // KYB answers the workspace gave on its Business verification page; a one-line address gives only its PIN code.
    entityType: saved.entityType || kyc?.entity_type || '',
    tradeName: saved.tradeName ?? kyc?.trade_name ?? '',
    addrLine: saved.addrLine || kyc?.address_line || '',
    addrCity: saved.addrCity || kyc?.address_city || '',
    addrState: saved.addrState || kyc?.address_state || '',
    addrPin: saved.addrPin || kyc?.address_pincode || '',
    signatoryName: saved.signatoryName || kyc?.authorized_name || '',
    signatoryDesignation: saved.signatoryDesignation || kyc?.authorized_designation || '',
    gstRegistered: saved.gstRegistered ?? kyc?.gst_registered ?? undefined,
    gstExemptReason: saved.gstExemptReason || kyc?.gst_exempt_reason || '',
    gstExemptNote: saved.gstExemptNote || kyc?.gst_exempt_note || '',
    kybDocs: { ...Object.fromEntries(kybDocs.map(r => [r.doc_type, onFileUpload(r)])), ...(saved.kybDocs ?? {}) },
    mobile: saved.mobile || kyc?.mobile || '',
    ownerName: saved.ownerName || ownerName || '',
    ...(bank && bankOk
      ? {
          bank: { accountNumber: bank.account_number ?? '', ifsc: bank.ifsc ?? '', holderName: bank.holder_name ?? '', upiId: bank.upi_id ?? '' },
          bankVerified: true,
        }
      : {}),
  }
  return (
    <OnboardWizard
      owner={owner}
      plans={plans}
      addons={addons}
      computeEnabled={computeSpecEnabled()}
      // A reopened application starts over at Plan, whatever step its draft was submitted from.
      initialDraft={{ current_step: reopened ? 0 : (draft?.current_step ?? 0), data: reopened ? { ...data, stepId: undefined } : data }}
      ownerName={ownerName}
      upgrade={{ tenantId: tenant.id, slug: tenant.slug, displayName: tenant.display_name }}
    />
  )
}
