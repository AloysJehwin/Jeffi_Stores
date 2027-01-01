import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { INDIA_REGION } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { listPlans, getOwnerTenants, getDraft, hasService, reopenDraft, restartDraft, getOwnerBankAccount, controlPlanePool } from '@/lib/tenant-registry'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import OnboardEntry from './OnboardEntry'
import OnboardWizard from './OnboardWizard'
import PaymentTrigger from './PaymentTrigger'
import OnboardShell from './OnboardShell'
import ReviewSitePreview from './_studio/ReviewSitePreview'
import PageHeader from '../dashboard/_components/PageHeader'
import { Card, Row } from '../dashboard/_components/Card'
import SetupProgress from '../dashboard/_components/SetupProgress'
import StoreClosed, { outcomeHeading } from '../dashboard/_components/StoreClosed'
import { loadSetupOutcome } from '@/lib/tenant-registry/provisioning'
import { localizeSteps, statusSteps, REVIEW_STEP, FINAL_STEP } from './steps'
import { Badge, Rise, primaryBtn, secondaryBtn } from './ui'
import { startStoreIfReady } from '@controller/lib/provisioning/start-store'
import { computeSpecEnabled } from '@controller/lib/compute/catalog'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { addonPrices, getRequestedAddons } from '@/lib/billing/requested-addons'
import { ADDON_INFO, type AddonId } from '@/lib/billing/addons'
import { paymentRequired } from '@/lib/billing/payment-required'
import { installedBySetup, savedDesign } from '@controller/lib/site-studio/setup'
import { designPaid } from '@controller/lib/site-studio/allowance'
import { releaseStoreStudio } from '@controller/lib/site-studio/sessions'
import { centralRazorpay } from '@/lib/integrations/central'
import { getKybRecord, listKybDocuments, type KybDocRow } from '@controller/lib/kyb/store'
import type { KybUpload } from './kyb'
import { currentSubscription } from '@controller/lib/billing/subscription'
import { checkoutAddonBacks } from '@controller/lib/billing/coupon-preview'
import { platformPay } from '@controller/lib/region/intl-billing'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { StoreRegionProvider } from '@controller/components/ecom/StoreRegion'
import { loadUsdInr } from '@/lib/billing/fx'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { visitorPrices } from '../_ui/page-prices'
import { typedAbout, typedStoreName } from '../_ui/store-name'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('onboard.page.metaTitle') }
}

/** A plan + interval carried from the pricing page, kept only when it names an active store plan. */
function pickedPlan(
  plans: { slug: string }[],
  q: { plan?: string; interval?: string }
): { planSlug: string; interval: 'monthly' | 'yearly' } | null {
  if (!q.plan || !plans.some(p => p.slug === q.plan)) return null
  return { planSlug: q.plan, interval: q.interval === 'yearly' ? 'yearly' : 'monthly' }
}

const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })

/** After submit: the console shell with the store's name in the rail and the steps so far. */
function StatusLayout({
  owner,
  tenant,
  currentStep,
  payment = true,
  abroad = false,
  children,
}: {
  owner: { email: string; name: string | null }
  tenant: { slug: string; display_name: string }
  currentStep: number
  /** The last step: checkout (Mandatory, and assumed before approval) or the build (Optional, where a store abroad starts). */
  payment?: boolean
  abroad?: boolean
  children: React.ReactNode
}) {
  const t = useTranslations('controller.ecom')
  return (
    <OnboardShell
      owner={owner}
      heading={tenant.display_name}
      subheading={`${tenant.slug}.jeffistores.in`}
      steps={localizeSteps(statusSteps(payment), t, abroad)}
      current={currentStep}
    >
      <Rise className="w-full">{children}</Rise>
    </OnboardShell>
  )
}

export default async function OnboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; plan?: string; interval?: string; again?: string; service?: string; name?: string; about?: string; country?: string }>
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
  const t = await getTranslations('controller.ecom')

  // A terminated (deprovisioned) store does not hold its owner here: they may apply again, and the
  // wizard offers what the deprovision kept for them.
  const all = await getOwnerTenants(owner.id)
  const existing = all.filter(x => x.status !== 'terminated')
  if (existing.length > 0) {
    const tenant = existing[0]
    if (!hasService(tenant, 'store') && !tenant.store_request) {
      const q = await searchParams
      if (q.mode !== 'add-store') redirect('/dashboard')
      return <UpgradeWizard ownerId={owner.id} owner={who} tenant={tenant} query={q} />
    }
    // Stopped (its setup failed, or it isn't served): the overview says why. It is no longer under review.
    if (tenant.status === 'active' || tenant.status === 'suspended') redirect('/dashboard')
    const region = await readTenantRegion(tenant.id).catch(() => INDIA_REGION)
    const abroad = !region.isIndia

    // Subscription just went active (first charge landed via webhook before the engine kicked off).
    if (tenant.status === 'awaiting_payment' && tenant.subscription_status === 'active') {
      if (await startStoreIfReady(tenant.id)) redirect('/onboard')
    }

    // Approved + awaiting payment → show the payment link (owner completes the subscription here).
    if (tenant.status === 'awaiting_payment' && tenant.razorpay_subscription_id) {
      const design = await savedDesign(tenant.id).catch(() => null)
      const look = design && (await installedBySetup(design)) ? (design.direction as { name?: string } | null)?.name : null
      const india = (await platformPay(tenant.id)) === 'india'
      const current = await currentSubscription(tenant.id).catch(() => null)
      const addonBacks = current ? await checkoutAddonBacks(tenant.id).catch(() => []) : []
      const sub = india ? null : current
      const first = current?.coupon?.first
      return (
        <StatusLayout owner={who} tenant={tenant} currentStep={FINAL_STEP} abroad={abroad}>
          <PaymentTrigger
            subscriptionId={tenant.razorpay_subscription_id}
            checkoutUrl={tenant.razorpay_checkout_url}
            slug={tenant.slug}
            displayName={tenant.display_name}
            ownerEmail={owner.email}
            ownerName={owner.name}
            planName={tenant.plan ?? 'Basic'}
            plan={{ slug: tenant.plan ?? 'basic', monthlyPrice: tenant.monthly_price_inr, interval: tenant.billing_interval }}
            razorpayKeyId={(await centralRazorpay().catch(() => null))?.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? ''}
            savedLook={look}
            savedPaid={designPaid(design) === 'ai'}
            abroad={sub && { amountInr: sub.amountPaise / 100, yearly: sub.interval === 'yearly', usdRate: await dollarRate() }}
            upiAutopay={india && await getFeatureFlags().then(f => (f as { upiEnabled?: boolean }).upiEnabled === true, () => false)}
            firstPayment={current && first ? { code: first.code, months: first.months, firstPaise: first.paise, thenPaise: current.amountPaise, yearly: current.interval === 'yearly', startsAt: current.startAt } : null}
            addonBacks={addonBacks}
          />
        </StatusLayout>
      )
    }

    // Approved but the Razorpay subscription/checkout link isn't ready yet.
    if (tenant.status === 'awaiting_payment') {
      return (
        <StatusLayout owner={who} tenant={tenant} currentStep={FINAL_STEP} payment={paymentRequired(tenant)} abroad={abroad}>
          <PageHeader eyebrow={t('onboard.page.eyebrow')} title={t('onboard.page.approved')} actions={<Badge tone="sage">{t('onboard.page.approved')}</Badge>} />
          <Card>
            <p className="text-sm text-foreground-secondary">
              {paymentRequired(tenant) ? t('onboard.page.linkGenerating') : t('onboard.page.setupStarting')}
            </p>
            <a href="/onboard" className={`${secondaryBtn} mt-4 w-full sm:w-auto`}>
              {t('onboard.page.refresh')}
            </a>
          </Card>
        </StatusLayout>
      )
    }

    // Paid (Mandatory) or approved (Optional) → the engine is building infra. Show a setting-up state (no payment link).
    if (tenant.status === 'provisioning') {
      return (
        <StatusLayout owner={who} tenant={tenant} currentStep={FINAL_STEP} payment={paymentRequired(tenant)} abroad={abroad}>
          <PageHeader eyebrow={t('onboard.page.eyebrow')} title={t('onboard.page.settingUpTitle')} actions={<Badge tone="peach">{t('onboard.page.settingUpBadge')}</Badge>} />
          <Card>
            <div className="flex items-start gap-3 text-sm text-foreground-secondary">
              <span className="mt-0.5 w-4 h-4 shrink-0 border-2 border-[var(--console-terracotta)] border-t-transparent rounded-full motion-safe:animate-spin" />
              <p className="min-w-0 break-words">
                {t.rich(paymentRequired(tenant) ? 'onboard.page.settingUpPaid' : 'onboard.page.settingUpApproved', {
                  host: `${tenant.slug}.jeffistores.in`,
                  b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                })}
              </p>
            </div>
            <div className="mt-5 border-t border-border-default pt-4">
              {/* A stopped setup names its closing day on the store's clock. */}
              <StoreRegionProvider country={region.country} zone={region.timeZone} currency={region.currency}>
                <SetupProgress tenantId={tenant.id} slug={tenant.slug} />
              </StoreRegionProvider>
            </div>
            <a href="/dashboard" className={`${primaryBtn} mt-5 w-full sm:w-auto`}>
              {t('onboard.goToDashboard')}
            </a>
          </Card>
          <div className="mt-4 empty:hidden">
            <ReviewSitePreview setup />
          </div>
        </StatusLayout>
      )
    }

    if (tenant.status === 'rejected') {
      return (
        <StatusLayout owner={who} tenant={tenant} currentStep={REVIEW_STEP} payment={!abroad} abroad={abroad}>
          <PageHeader eyebrow={t('onboard.page.eyebrow')} title={t('onboard.page.rejectedTitle')} actions={<Badge tone="red">{t('onboard.page.rejected')}</Badge>} />
          <Card>
            <p className="text-sm text-foreground-secondary">
              {abroad ? t('onboard.intl.page.rejectedBody') : t('onboard.page.rejectedBody')}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="mailto:support@jeffistores.in" className={`${primaryBtn} w-full sm:w-auto`}>
                {t('onboard.page.contactSupport')}
              </a>
              {/* Shows what was not accepted, and takes the new copy. */}
              <a href="/dashboard/business" className={`${secondaryBtn} w-full sm:w-auto`}>
                {t('business.title')}
              </a>
            </div>
          </Card>
        </StatusLayout>
      )
    }

    // pending_approval — under review
    const [allPlans, priceRow, requested, prices] = await Promise.all([
      listPlans('any', { cached: true }),
      controlPlanePool()
        .query<{ price: string | null }>(`SELECT price_inr_month AS price FROM tenant_compute WHERE tenant_id = $1`, [tenant.id])
        .catch(() => ({ rows: [] as { price: string | null }[] })),
      getRequestedAddons(tenant.id).catch(() => [] as AddonId[]),
      addonPrices().catch(() => []),
    ])
    const planName = allPlans.find(p => p.slug === tenant.plan)?.name ?? tenant.plan
    const priceMonth = priceRow.rows[0]?.price == null ? null : Number(priceRow.rows[0].price)
    const yearly = tenant.billing_interval === 'yearly'
    const nextValues = { name: tenant.display_name, b: (chunks: React.ReactNode) => <span className="font-semibold text-foreground">{chunks}</span> }
    return (
      <StatusLayout owner={who} tenant={tenant} currentStep={REVIEW_STEP} payment={!abroad} abroad={abroad}>
        <PageHeader
          eyebrow={t('onboard.page.eyebrow')}
          title={t('onboard.page.underReview')}
          description={t('onboard.page.reviewDescription', { time: t('shared.reviewTime') })}
          actions={<Badge tone="peach">{t('onboard.page.underReview')}</Badge>}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title={t('onboard.page.applicationCard')}>
            <div className="space-y-2.5">
              <Row label={t('onboard.page.store')} value={tenant.display_name} />
              <Row label={t('onboard.page.subdomain')} mono value={`${tenant.slug}.jeffistores.in`} />
              {planName && <Row label={t('onboard.page.plan')} value={planName} />}
              {planName && priceMonth != null && (
                <Row
                  label={t('onboard.page.price')}
                  value={
                    !abroad
                      ? yearly ? t('onboard.price.perYearInclGst', { amount: inr(priceMonth * 10) }) : t('onboard.price.perMonthInclGst', { amount: inr(priceMonth) })
                      : yearly ? t('billing.priceYr', { amount: inr(priceMonth * 10) }) : t('billing.priceMo', { amount: inr(priceMonth) })
                  }
                />
              )}
              {requested.length > 0 && (
                <Row
                  label={t('onboard.page.addons')}
                  value={t('onboard.page.addonsFromWallet', {
                    list: requested
                      .map(id => {
                        const p = prices.find(x => x.id === id)
                        return p ? t('onboard.price.addonPerMonth', { name: ADDON_INFO[id].name, amount: inr(p.priceInr) }) : ADDON_INFO[id].name
                      })
                      .join(', '),
                  })}
                />
              )}
            </div>
          </Card>
          <Card title={t('onboard.page.nextCard')}>
            <p className="text-sm text-foreground-secondary break-words">
              {abroad ? t.rich('onboard.intl.page.nextBody', nextValues) : t.rich('onboard.page.nextBody', nextValues)}
            </p>
          </Card>
        </div>
      </StatusLayout>
    )
  }

  // "Free business website" sign-ups skip the service picker, as if they had picked Showcase there (service=store: the store).
  const query = await searchParams
  if (query.service === 'showcase') redirect('/onboard/showcase')

  const [plans, draft, addons, usdRate, showcase] = await Promise.all([
    listPlans('store', { cached: true }),
    getDraft(owner.id),
    addonPrices().catch(() => []),
    dollarRate(),
    getLocale().then(locale => visitorPrices(query.country, locale)),
  ])

  // The store the last application made was stopped or closed: say so, and what comes next, until they start again.
  const last = all[0]
  if (last && draft?.status === 'submitted' && query.again !== '1') {
    const outcome = await loadSetupOutcome(last, owner.id, all).catch(() => null)
    if (outcome) {
      const { isIndia, timeZone } = await readTenantRegion(last.id).catch(() => INDIA_REGION)
      const h = outcomeHeading(t, outcome)
      return (
        <StatusLayout owner={who} tenant={last} currentStep={FINAL_STEP} payment={paymentRequired(last)} abroad={!isIndia}>
          <PageHeader eyebrow={t('onboard.page.eyebrow')} title={h.title} actions={<Badge tone={h.tone}>{h.badge}</Badge>} />
          <Card>
            <StoreClosed outcome={outcome} slug={last.slug} zone={timeZone} heading={false} />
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

  // A plan picked on the pricing page, and the shop name and words typed on the first page, start the wizard, unless a
  // draft is already in progress. The words open the site's brief; the owner still picks how the site is made.
  const fresh = !draft || submitted
  const named = fresh ? typedStoreName(query.name) : null
  const picked = fresh ? pickedPlan(plans, query) : null
  const about = fresh ? typedAbout(query.about) : null
  const seed = picked || named || about ? { ...picked, ...(named ? { displayName: named } : {}), ...(about ? { site: { description: about, typed: true } } : {}) } : null
  const initialDraft = draft
    ? { current_step: submitted ? 0 : draft.current_step, data: seed ? { ...carried, ...seed } : carried }
    : seed
      ? { current_step: 0, data: seed }
      : null
  // The new application gets an editable draft: autosave skips a submitted one, so the KYB checks read the previous
  // application's answers and submit couldn't record a restore choice.
  if (submitted && initialDraft) await restartDraft(owner.id, initialDraft.data)
  await releaseStoreStudio(owner.id).catch(e => console.warn('[onboard] the closed store’s site was not released', (e as Error)?.message))

  return (
    <OnboardEntry
      owner={who}
      plans={plans}
      addons={addons}
      computeEnabled={computeSpecEnabled()}
      initialDraft={initialDraft}
      reusingPreviousDetails={submitted}
      ownerName={owner.name}
      usdRate={usdRate}
      yearlyMonths={YEARLY_MULTIPLIER}
      startWithStore={query.service === 'store'}
      showcasePrice={showcase.showcase_site.text}
    />
  )
}

/** Rupees to the dollar, for the guide figure beside a price abroad; null when the rate is unknown. */
const dollarRate = () => loadUsdInr().then(f => f.rate, () => null)

/** What a new application takes from a submitted draft: what belongs to the owner, not to the previous store. */
const OWNER_KEYS = [
  'bizName', 'bizType', 'pan', 'bizAddress', 'gstNumber', 'gstS3Key', 'gstFilename', 'wh', 'bank', 'bankVerified', 'mobile', 'ownerName',
  'entityType', 'tradeName', 'addrLine', 'addrCity', 'addrState', 'addrPin', 'signatoryName', 'signatoryDesignation',
  'gstRegistered', 'gstExemptReason', 'gstExemptNote', 'regDocType', 'kybDocs', 'intlKyb',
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
  const [allPlans, kyc, kybDocs, bank, addons, usdRate] = await Promise.all([
    listPlans('store', { cached: true }),
    getKybRecord(tenant.id),
    listKybDocuments(tenant.id).catch(() => [] as KybDocRow[]),
    getOwnerBankAccount(ownerId).catch(() => null),
    addonPrices().catch(() => []),
    dollarRate(),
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
      usdRate={usdRate}
      yearlyMonths={YEARLY_MULTIPLIER}
      upgrade={{ tenantId: tenant.id, slug: tenant.slug, displayName: tenant.display_name }}
    />
  )
}
