'use client'

import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { countryInfo, formatDate } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import AdminSelect from '@/components/admin/AdminSelect'
import { HOME_COUNTRY, SIGNUP_ALLOWLIST, draftRegion, signupAccess, signupCountryCodes, signupCurrency, signupTimeZone } from '@controller/lib/region/signup-countries'
import { CheckMark } from '@controller/app/(ecom)/ecom/Shapes'
import { usdText } from '@controller/lib/ecom/usd'
import { Segmented } from '../_ui'
import { CountUp, Reveal, Zari } from '../_ui/motion'
import CouponField from '../_ui/CouponField'
import { AddonCouponNote, PlanCouponLine } from '../_ui/CouponBill'
import ListPrice from '../_ui/ListPrice'
import { listPrice } from '@controller/lib/region/list-price'
import type { QuoteCoupon } from '@controller/lib/billing/coupon-preview'
import { useToast } from '@/contexts/ToastContext'
import { PhoneInput } from '../_ui/phone'
import { trackStoreApplication } from '@controller/lib/client/ecom-analytics'
import { ComputeConfigurator, type ComputeChoice } from '../_compute/ComputeConfigurator'
import PageHeader from '../dashboard/_components/PageHeader'
import { Card, Row } from '../dashboard/_components/Card'
import OnboardShell from './OnboardShell'
import { INTL_STEPS, WIZARD_STEPS, localizeSteps, resumeStep, stepIndex, type WizardStepKey } from './steps'
import { PopCheck, StepSlide } from './fx'
import { errorCls, fieldInput, fieldLabel, ghostBtn, noteCls, primaryBtn } from './ui'
import { ADDON_INFO, cleanAddonIds, type AddonId, type AddonPrice } from '@/lib/billing/addons'
import { merchantAgreementSlug } from '@/lib/legals/merchant-agreement'
import ContactFields from '../_domains/ContactFields'
import ReviewSitePreview from './_studio/ReviewSitePreview'
import SiteStudio, { summaryAfter, type SiteMode, type StudioSummary } from './_studio/SiteStudio'
import SiteBuildBanner, { buildBannerHidden } from './_studio/SiteBuildBanner'
import { useLeavePaid } from './_studio/leave-paid'
import { designPaidFor, paidSomething, siteGap } from './_studio/site-step'
import type { StudioView } from './_studio/api'
import GiftCard, { FreeChip } from './_studio/GiftCard'
import StoreStep, { type DomainPick } from './StoreStep'
import { BusinessStep, GstStep } from './BusinessSteps'
import IntlBusinessStep from './IntlBusinessStep'
import PayoutsStep from './PayoutsStep'
import { IntlAddressFields, IntlPhoneInput, PhoneHint } from './IntlFields'
import { EMPTY_ADDRESS, INTL_DOC_ORDER, intlBusinessIssue, intlKybPayload, intlPickupDone, prefillIntl, withPickupAddress } from './kyb-intl'
import KybDocField from './KybDocField'
import { categoryLabel, complianceText, uploadKyc } from './CompliancePanel'
import { initialStoreDetails, storeDetailsPayload, storeDetailsProblem, type StoreDetails } from './store-details'
import {
  businessIssue,
  camel,
  checkBlocked,
  checkCurrent,
  composeAddress,
  docLabel,
  EMPTY_INTL_KYB,
  gstIssue,
  initialKyb,
  isKybDoc,
  kybPayload,
  patchDoc,
  prefillBusiness,
  type KybState,
  type KybUpload,
} from './kyb'
import { DOCS, RESTRICTED_QUESTION, complianceProblem, compliancePlan, planQuestions, requiredDocs, type ComplianceState } from '@controller/lib/catalog/compliance'
import { addressLineOf, intlComplianceProblem, isE164, normalizeTaxId, oneLineAddress, taxIdRequired } from '@controller/lib/kyb/intl'
import { ENTITY_TYPES, kycBusinessType } from '@controller/lib/kyb/ids'
import { GST_EXEMPT_REASONS } from '@controller/lib/kyb/requirements'
import { contactText, EMPTY_CONTACT, type DomainContact } from '../_domains/types'
import { defaultContact } from '@controller/lib/domains/contact'
import Ltr from '@/components/ui/Ltr'
import { storeSlug } from '../_ui/store-name'

// ── Types ─────────────────────────────────────────────────────────────────────
interface Plan {
  slug: string
  name: string
  tier: number
  monthly_price_inr: string
}
type Interval = 'monthly' | 'yearly'

const STEPS = WIZARD_STEPS
const SOFT_WHITE = { color: 'rgb(255 255 255 / 0.8)' }

/** A draft's site choice: none on a new application. Drafts without one: skipped → self, a theme's site → theme, an
 *  AI site or brief → ai; words from the first page (typed) choose nothing. */
function initSiteMode(s: { mode?: string; skip?: boolean; typed?: boolean; description?: string; studio?: { theme?: boolean } }): SiteMode | null {
  if (s.mode === 'ai' || s.mode === 'theme' || s.mode === 'self') return s.mode
  if (s.skip) return 'self'
  if (s.studio) return s.studio.theme ? 'theme' : 'ai'
  return !s.typed && (s.description ?? '').trim().length >= 10 ? 'ai' : null
}

const S = Object.fromEntries(WIZARD_STEPS.map(s => [s.key, s.id])) as Record<WizardStepKey, number>
const REVIEW = stepIndex('review')

const HTTPS_URL = /^https:\/\/[^\s/$.?#][^\s]*$/i

// ── Styles ────────────────────────────────────────────────────────────────────
const inp = fieldInput
const lbl = fieldLabel

// Same shape check as the bank endpoint (lib/payments/bank-verify.ts).
const UPI_ID_RE = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/
const IN_MOBILE = /^\+91[6-9]\d{9}$/
const NUMERIC_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric' }

// The Review step shows these partly hidden: AB•••••34F, ••••6741, 94••••99@ybl.
const maskPan = (p: string) => (p.length > 5 ? `${p.slice(0, 2)}${'•'.repeat(p.length - 5)}${p.slice(-3)}` : '•'.repeat(p.length))
const maskAccount = (a: string) => `••••${String(a).slice(-4)}`
function maskUpi(id: string) {
  const at = id.lastIndexOf('@')
  const name = at > 0 ? id.slice(0, at) : id
  return `${name.length > 4 ? `${name.slice(0, 2)}••••${name.slice(-2)}` : `${name.slice(0, 1)}•••`}${at > 0 ? id.slice(at) : ''}`
}

/** What a deprovision kept for this owner (GET /api/ecom/onboard/restore-available). */
interface RestoreArchive {
  id: string
  slug: string
  displayName: string | null
  expiresAt: string
  database: boolean
  media: boolean
  config: boolean
}
const RESTORE_ITEMS = ['database', 'media', 'config'] as const

// ── Main Wizard ────────────────────────────────────────────────────────────────
export default function OnboardWizard({
  owner,
  plans,
  addons = [],
  initialDraft,
  reusingPreviousDetails,
  ownerName,
  extraServices = [],
  upgrade,
  computeEnabled = false,
  usdRate = null,
  yearlyMonths,
}: {
  /** Shown in the rail with the sign-out button. */
  owner: { email: string; name: string | null }
  plans: Plan[]
  /** Add-ons offered on the Plan step, with their live monthly prices. */
  addons?: AddonPrice[]
  /** Owners pick their server size here (COMPUTE_SPEC_ENABLED). */
  computeEnabled?: boolean
  /** A services workspace adding a store: the tenant (and its subdomain) already exists. */
  upgrade?: { tenantId: string; slug: string; displayName: string }
  /** Messaging / documents picked alongside the store on the service picker. */
  extraServices?: ('messaging' | 'documents')[]
  /** Name on the owner's sign-in account, used only to prefill the editable name field. */
  ownerName?: string | null
  initialDraft?: { current_step: number; data: Record<string, any> } | null
  /** Opening a second store: the owner's own details were carried over, the previous store's were not. */
  reusingPreviousDetails?: boolean
  /** Rupees to the dollar: outside India the plan's price also reads in dollars, as a guide. */
  usdRate?: number | null
  /** The months a year paid at once costs (billing's YEARLY_MULTIPLIER, the price book's yearlyMonths). */
  yearlyMonths: number
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const day = (v: string) => formatDate(v, locale, NUMERIC_DATE)
  const router = useRouter()
  const { showToast } = useToast()
  const init = initialDraft?.data ?? {}

  // A draft resumes at its step's key; one saved before the reorder by what its position meant then.
  const [step, setStep] = useState<number>(() => resumeStep(initialDraft?.current_step, init.stepId))
  // The furthest step reached this visit: the rail links back and forward up to it.
  const [furthest, setFurthest] = useState<number>(step)
  const key: WizardStepKey = WIZARD_STEPS[step].key
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)

  // Plan
  // A draft may name a plan that has since been retired (Starter): start from Basic instead.
  const [planSlug, setPlanSlug] = useState<string>(
    plans.some(p => p.slug === init.planSlug) ? init.planSlug : (plans.find(p => p.slug === 'basic') ?? plans[0])?.slug ?? 'basic'
  )
  const [interval, setInterval] = useState<Interval>(init.interval ?? 'monthly')
  // The owner's coupons on this price, as the server prices them; a code taken asks again.
  const [coupon, setCoupon] = useState<QuoteCoupon | null>(null)
  const [couponVersion, setCouponVersion] = useState(0)
  const [compute, setCompute] = useState<ComputeChoice | null>(null)
  // Add-ons: nothing is charged here; they are bought from the store wallet once the store is live.
  const [addonIds, setAddonIds] = useState<AddonId[]>(() => cleanAddonIds(init.addons).filter(id => addons.some(a => a.id === id)))

  // Where the business is based. A new application starts from the visitor's country, a draft from its own answer
  // (India for one saved before the question). Outside India it waits on the waitlist until sign-ups there open.
  const initRegion = draftRegion(init.region)
  const [country, setCountry] = useState<string>(initRegion?.country ?? HOME_COUNTRY)
  const countryChosen = useRef(!!initRegion || !!initialDraft)
  const [intlOpen, setIntlOpen] = useState(false)
  const [regionLoaded, setRegionLoaded] = useState(false)
  const [regionCurrency, setRegionCurrency] = useState<string | null>(initRegion?.currency ?? null)
  const [regionZone, setRegionZone] = useState<string | null>(initRegion?.timeZone ?? null)
  const [browserZone, setBrowserZone] = useState<string | null>(null)
  const abroad = country !== HOME_COUNTRY
  const waitlisted = signupAccess(country, intlOpen) !== 'open'
  const onWaitlist = regionLoaded && waitlisted
  const storeCurrency = abroad ? regionCurrency ?? signupCurrency(country) : null
  const storeZone = abroad ? regionZone ?? signupTimeZone(country, browserZone) : null
  const pickCountry = (c: string) => {
    countryChosen.current = true
    setCountry(c)
    setRegionCurrency(null)
    setRegionZone(null)
  }
  const regionNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      return null
    }
  }, [locale])
  const countryName = useCallback(
    (c: string) => {
      try {
        return regionNames?.of(c) ?? countryInfo(c)?.english ?? c
      } catch {
        return countryInfo(c)?.english ?? c
      }
    },
    [regionNames]
  )
  // Home first, then the pilot countries, then the rest (waitlist only), each by name.
  const countryOptions = useMemo(() => {
    const pilot = intlOpen ? t('onboard.region.groupOpen') : t('onboard.region.groupSoon')
    const other = t('onboard.region.groupOther')
    const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, locale)
    const rest = signupCountryCodes().map(c => ({ value: c, label: countryName(c), group: SIGNUP_ALLOWLIST.includes(c) ? pilot : other }))
    return [
      { value: HOME_COUNTRY, label: countryName(HOME_COUNTRY) },
      ...rest.filter(o => o.group === pilot).sort(byName),
      ...rest.filter(o => o.group === other).sort(byName),
    ]
  }, [countryName, intlOpen, locale, t])
  // Abroad SMS and WhatsApp need a number of the store's own, which staff bind later: Billing offers the add-on then.
  const offered = useMemo(() => (abroad ? addons.filter(a => a.id !== 'messaging') : addons), [abroad, addons])
  const pickedIds = useMemo(() => addonIds.filter(id => offered.some(a => a.id === id)), [addonIds, offered])
  const addonsMonth = offered.filter(a => pickedIds.includes(a.id)).reduce((sum, a) => sum + a.priceInr, 0)

  // Store: what the site shows, what it sells and the licences that needs (StoreStep).
  const [displayName, setDisplayName] = useState(init.displayName ?? '')
  const [slug, setSlug] = useState(init.slug ?? '')
  const [slugEdited, setSlugEdited] = useState(!!init.slug)
  const [productCats, setProductCats] = useState<string[]>(init.productCats ?? [])
  const [details, setDetails] = useState<StoreDetails>(() => initialStoreDetails(init, owner.email))
  const [compliance, setCompliance] = useState<ComplianceState>(() => ({
    answers: { ...(init.compliance?.answers ?? {}) },
    docs: { ...(init.compliance?.docs ?? {}) },
  }))

  // Business and GST (KYB): the answers, the PAN card, and the GST certificate or a registration proof, each checked
  // automatically as it is uploaded. The ref has the latest answers for a check started before a re-render.
  const [kyb, setKyb] = useState<KybState>(() => initialKyb(init))
  const kybRef = useRef(kyb)
  kybRef.current = kyb
  const [checking, setChecking] = useState<Record<string, boolean>>({})
  const [checkErr, setCheckErr] = useState<Record<string, string>>({})
  const bizType = kyb.entityType ? kycBusinessType(kyb.entityType) : ''
  const bizAddress = abroad ? oneLineAddress(country, kyb.intlKyb ?? EMPTY_INTL_KYB) : composeAddress(kyb)

  // Warehouse
  const [dailyPayout, setDailyPayout] = useState(init.dailyPayout ?? false)
  const [ownDelhivery, setOwnDelhivery] = useState(init.ownDelhivery ?? false)
  // The Delhivery token is a secret like the Razorpay key secret: it lives only in local state and is
  // sent once to submit(), never round-tripped through the cleartext autosave `data` blob.
  const [delhiveryToken, setDelhiveryToken] = useState('')
  const [ownShiprocket, setOwnShiprocket] = useState(init.ownShiprocket ?? false)
  // Like the token, the Shiprocket login stays in local state and goes only to submit().
  const [shiprocketEmail, setShiprocketEmail] = useState('')
  const [shiprocketPassword, setShiprocketPassword] = useState('')
  // A draft saved before a field existed lacks it: the defaults fill it in.
  const [wh, setWh] = useState({ originPincode: '', pickupLocation: '', sellerName: '', sellerAddress: '', sellerPhone: '', ...init.wh })
  const [pinCheck, setPinCheck] = useState<{ state: 'idle' | 'checking' | 'ok' | 'warn' | 'bad'; msg: string }>({
    state: 'idle',
    msg: '',
  })

  // Bank
  const [bank, setBank] = useState({ accountNumber: '', ifsc: '', holderName: '', upiId: '', ...(init.bank ?? {}) })
  const upiIdOk = !bank.upiId || UPI_ID_RE.test(bank.upiId)
  const [ownRazorpay, setOwnRazorpay] = useState(init.ownRazorpay ?? false)
  // key_id is public and safe to round-trip the draft; the two secrets live only in local state and
  // are sent once to submit() — they must never enter the cleartext autosave `data` blob.
  const [rzpKeyId, setRzpKeyId] = useState(init.razorpayKeyId ?? '')
  const [rzpKeySecret, setRzpKeySecret] = useState('')
  const [rzpWebhookSecret, setRzpWebhookSecret] = useState('')
  const [bankVerified, setBankVerified] = useState(init.bankVerified ?? false)
  // True only when a penny-drop actually confirmed the holder name; false when the account was
  // merely accepted. Keeps the UI from claiming a verification that did not happen.
  const [bankNameConfirmed, setBankNameConfirmed] = useState(false)
  const [bankMsg, setBankMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [bankOnFile, setBankOnFile] = useState(!!upgrade && !!init.bankVerified)

  // Branding & legals (the logo is uploaded in the Store step; the AI studio and the site use it)
  const [ownerFullName, setOwnerFullName] = useState<string>(init.ownerName ?? ownerName ?? '')
  const [mobile, setMobile] = useState(init.mobile ?? '')
  const [logoS3Key, setLogoS3Key] = useState(init.logoS3Key ?? '')
  const [logoUrl, setLogoUrl] = useState(init.logoUrl ?? '')
  const [sealS3Key, setSealS3Key] = useState(init.sealS3Key ?? '')
  const [sealUrl, setSealUrl] = useState(init.sealUrl ?? '')
  const [uploadingSeal, setUploadingSeal] = useState(false)
  const [brandErr, setBrandErr] = useState<string | null>(null)
  const [legalsAccepted, setLegalsAccepted] = useState(init.legalsAccepted ?? false)

  // Your site (site.mode): a ready-made theme (one paid for and not applied here is the default theme once live), the
  // AI Site Studio (site_studio_sessions), or our standard design; none chosen on a new application. A theme or the AI's
  // design is paid for in the step. A studio site is installed after go-live. The brief is
  // kept on the draft too: in AI mode without a built site, the store's AI builds one from it once live. A site
  // already built stays on the draft (site.studio), so the Review row reads it before the studio is opened again.
  const initSite = (init.site ?? {}) as { mode?: string; skip?: boolean; typed?: boolean; description?: string; references?: string[]; studio?: { pages?: number; style?: string | null; theme?: boolean } }
  const [siteMode, setSiteMode] = useState<SiteMode | null>(() => initSiteMode(initSite))
  const [studio, setStudio] = useState<StudioSummary>({
    free: null,
    ready: !!initSite.studio,
    pages: Number(initSite.studio?.pages) || 0,
    style: initSite.studio?.style ?? null,
    themed: !!initSite.studio?.theme,
    description: initSite.description ?? '',
    references: (initSite.references ?? []).filter(r => HTTPS_URL.test(r)),
  })
  const [giftSeen, setGiftSeen] = useState<boolean>(!!init.studioGiftSeen)

  // Optional own domain (Store step), bought from the wallet once the store is approved.
  const [domainPick, setDomainPick] = useState<DomainPick | null>(init.domainPick ?? null)
  const [domainContact, setDomainContact] = useState<DomainContact>({ ...EMPTY_CONTACT, ...(init.domainContact ?? {}) })

  // Restore-on-re-onboard — detect a backup from a previously deprovisioned store.
  const [restoreBackup, setRestoreBackup] = useState<{ capturedAt: string; archive?: RestoreArchive } | null>(null)
  const [restoreOptIn, setRestoreOptIn] = useState<boolean>(init.restorePreviousData ?? false)
  // What to bring back from the archive a deprovision kept: the owner ticks each item.
  const [restorePick, setRestorePick] = useState<{ database: boolean; media: boolean; config: boolean }>({
    database: init.restore?.database ?? false,
    media: init.restore?.media ?? false,
    config: init.restore?.config ?? false,
  })

  useEffect(() => {
    let cancelled = false
    fetch('/api/ecom/onboard/restore-available')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && d?.available) setRestoreBackup({ capturedAt: d.capturedAt, archive: d.archive })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  // The visitor's country and whether sign-ups outside India are open; read in the browser, so the first render
  // matches the server's.
  useEffect(() => {
    let cancelled = false
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    setBrowserZone(zone || null)
    fetch(`/api/ecom/onboard/draft/region?${new URLSearchParams({ tz: zone, lang: navigator.language || '' })}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        setIntlOpen(d.intlOpen === true)
        if (!countryChosen.current && signupAccess(d.country, true) !== 'blocked') setCountry(String(d.country).toUpperCase())
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRegionLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])
  // Sent with the draft and the submit: only items the archive kept and the owner ticked.
  const restoreArchive = restoreBackup?.archive
  const restoreChoice = useMemo(() => {
    if (!restoreArchive) return undefined
    const c = {
      archiveId: restoreArchive.id,
      database: restoreArchive.database && restorePick.database,
      media: restoreArchive.media && restorePick.media,
      config: restoreArchive.config && restorePick.config,
    }
    return c.database || c.media || c.config ? c : undefined
  }, [restoreArchive, restorePick])
  // The earlier store's site comes back with its data: no design to choose or pay for.
  const siteBack = restoreArchive ? !!restoreChoice?.database : !!restoreBackup && restoreOptIn

  const effectiveSlug = upgrade ? upgrade.slug : slugEdited ? slug : storeSlug(displayName)
  const selectedPlan = plans.find(p => p.slug === planSlug)
  const monthly = Number(selectedPlan?.monthly_price_inr ?? 0)
  // The configurator only runs on the Plan step; a draft resumed past it keeps what was chosen there.
  const chosenSpec = compute?.spec ?? init.computeSpec ?? null
  const totalMonth: number | null = compute?.total?.total ?? (typeof init.priceInrMonth === 'number' ? init.priceInrMonth : null)
  const inr = (n: number) => formatPlatformMoney(Math.round(n), { fractionDigits: 0 })
  // As charged and as the pricing page shows it: the month in whole rupees; a year paid at once is yearlyMonths of them.
  const monthCharge = totalMonth == null ? null : Math.round(totalMonth)
  const yearCharge = monthCharge == null ? null : monthCharge * yearlyMonths
  const shownCharge = interval === 'yearly' ? yearCharge : monthCharge
  // The regular price struck through above it, as on the pricing page: a year's is twelve regular months.
  const listMonth = monthCharge == null ? null : listPrice(monthCharge)
  const shownList = listMonth == null ? null : interval === 'yearly' ? listMonth * 12 : listMonth
  const priceLabel =
    monthCharge == null || yearCharge == null
      ? null
      : interval === 'yearly'
        ? abroad
          ? t('onboard.intl.plan.priceYearly', { year: inr(yearCharge), month: inr(yearCharge / 12) })
          : t('onboard.wizard.priceYearly', { year: inr(yearCharge), month: inr(yearCharge / 12) })
        : abroad
          ? t('compute.perMonth', { price: inr(monthCharge) })
          : t('onboard.wizard.priceMonthly', { price: inr(monthCharge) })
  const usd = abroad && usdRate && shownCharge != null ? t('pricing.usd.approx', { amount: usdText(shownCharge, usdRate, locale) }) : null

  // ── Auto-save draft ──────────────────────────────────────────────────────────
  const autosave = useCallback(
    async (nextStep: number, kybNow: KybState = kyb, siteNow: SiteMode | null = siteMode) => {
      setSaving(true)
      const data = {
        stepId: WIZARD_STEPS[nextStep].key,
        // The draft route keeps a known country and sets the waitlist flag itself.
        region: { country, ...(abroad && regionCurrency ? { currency: regionCurrency } : {}), ...(abroad && regionZone ? { timeZone: regionZone } : {}) },
        planSlug,
        interval,
        computeSpec: chosenSpec,
        priceInrMonth: totalMonth,
        addons: pickedIds,
        displayName,
        slug: effectiveSlug,
        productCats,
        tagline: details.tagline,
        about: details.about,
        contact: details.contact,
        socials: details.socials,
        compliance,
        // KYB answers under their draft keys (kyb.ts); bizType and bizAddress for older readers.
        ...kybNow,
        bizType: kybNow.entityType ? kycBusinessType(kybNow.entityType) : '',
        bizAddress: composeAddress(kybNow),
        dailyPayout,
        ownDelhivery,
        ownShiprocket,
        wh,
        bank,
        ownRazorpay,
        razorpayKeyId: rzpKeyId,
        bankVerified,
        mobile,
        ownerName: ownerFullName,
        logoS3Key,
        logoUrl,
        sealS3Key,
        sealUrl,
        legalsAccepted,
        site: {
          ...(siteNow ? { mode: siteNow } : initSite.typed ? { typed: true } : {}),
          skip: siteNow === 'self',
          description: studio.description.trim(),
          style: 'auto',
          references: studio.references.filter(r => HTTPS_URL.test(r)).slice(0, 3),
          images: true,
          ...(studio.ready ? { studio: { pages: studio.pages, style: studio.style, ...(studio.themed ? { theme: true } : {}) } } : {}),
        },
        studioGiftSeen: giftSeen,
        restorePreviousData: restoreBackup && !restoreBackup.archive ? restoreOptIn : false,
        restore: restoreChoice,
        domainPick,
        domainContact: domainPick ? domainContact : undefined,
      }
      await fetch('/api/ecom/onboard/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: nextStep, data }),
      }).catch(() => {})
      setSaving(false)
    },
    [
      country,
      abroad,
      regionCurrency,
      regionZone,
      planSlug,
      interval,
      chosenSpec,
      totalMonth,
      pickedIds,
      displayName,
      effectiveSlug,
      productCats,
      details,
      compliance,
      kyb,
      dailyPayout,
      ownDelhivery,
      ownShiprocket,
      wh,
      bank,
      ownRazorpay,
      rzpKeyId,
      bankVerified,
      mobile,
      ownerFullName,
      logoS3Key,
      logoUrl,
      sealS3Key,
      sealUrl,
      legalsAccepted,
      siteMode,
      studio,
      giftSeen,
      restoreBackup,
      restoreOptIn,
      restoreChoice,
      domainPick,
      domainContact,
    ]
  )

  const onStudioSummary = useCallback((x: StudioSummary) => setStudio(x), [])
  // Read again on the other steps and at Review while the site builds in the background.
  const onStudioView = useCallback((v: StudioView) => setStudio(s => summaryAfter(s, v)), [])
  const onGiftSeen = useCallback(() => setGiftSeen(true), [])

  // A country that can't sign up yet is saved as soon as it shows (the draft route marks it waitlisted), and a new
  // country is kept without waiting for Continue. Not on first load, unless that load shows the waitlist.
  const shownCountry = useRef<string | null>(null)
  useEffect(() => {
    if (!regionLoaded) return
    const first = shownCountry.current === null
    shownCountry.current = country
    if (key !== 'plan' || (first && !waitlisted)) return
    void autosave(step)
  }, [regionLoaded, country, waitlisted]) // eslint-disable-line react-hooks/exhaustive-deps -- when the country or its access changes
  // A draft past the Plan step whose country is closed (sign-ups shut again) goes back to it, where the waitlist shows.
  useEffect(() => {
    if (regionLoaded && waitlisted && step > S.plan) setStep(S.plan)
  }, [regionLoaded, waitlisted, step])

  async function goTo(target: number, site?: SiteMode) {
    // Outside India, nothing past the Plan step until sign-ups there open; and no GST step, so moving onto it moves past it.
    const next = abroad && target === S.gst ? target + (target > step ? 1 : -1) : target
    if (waitlisted && next > S.plan) return
    await autosave(next, undefined, site)
    setStep(next)
    setFurthest(f => Math.max(f, next))
  }

  // ── KYB documents: uploaded, then checked against the answers (saved to the draft first, which the check reads) ──
  const patchKybDoc = (docType: string, patch: Partial<KybUpload>) => setKyb(k => patchDoc(k, docType, patch))

  async function runCheck(docType: string, upload: KybUpload, kybNow: KybState = kybRef.current) {
    // Only for the file it checked: one replaced meanwhile gets its own check.
    const settle = (patch: Partial<KybUpload>) =>
      setKyb(k => {
        const u = k.kybDocs[docType]
        return u?.s3Key === upload.s3Key ? { ...k, kybDocs: { ...k.kybDocs, [docType]: { ...u, ...patch } } } : k
      })
    // A check that didn't run leaves the file unchecked (a reviewer looks), never blocked on an older result.
    const failed = (msg: string) => {
      settle({ analysis: undefined })
      setCheckErr(e => ({ ...e, [docType]: msg }))
    }
    setChecking(c => ({ ...c, [docType]: true }))
    setCheckErr(e => ({ ...e, [docType]: '' }))
    try {
      await autosave(step, kybNow)
      const res = await fetch('/api/ecom/onboard/kyb-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ s3Key: upload.s3Key, docType, number: upload.number?.trim() || undefined, expiresOn: upload.expiresOn || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) settle({ analysis: data.analysis ?? null, ack: false })
      else failed(data.error || t('onboard.wizard.checkDidNotRun'))
    } catch {
      failed(t('onboard.wizard.networkError'))
    } finally {
      setChecking(c => ({ ...c, [docType]: false }))
    }
  }

  async function uploadKybDoc(docType: string, file: File) {
    const s3Key = await uploadKyc(file, docType)
    const reset: Partial<KybUpload> = { s3Key, fileName: file.name, analysis: undefined, ack: false, status: undefined }
    const next = patchDoc(kybRef.current, docType, reset)
    patchKybDoc(docType, reset)
    setCheckErr(e => ({ ...e, [docType]: '' }))
    if (!checkBlocked(docType, next)) await runCheck(docType, next.kybDocs[docType], next)
  }

  const renderDoc = (docType: string, label: string) => {
    const u = kyb.kybDocs[docType]
    return (
      <KybDocField
        id={`kyb-${docType}`}
        label={label}
        // i18n-keys: controller.ecom.onboard.kybDoc.*
        hint={isKybDoc(docType) ? t(`onboard.kybDoc.${camel(docType)}.hint`) : undefined}
        upload={u}
        current={checkCurrent(docType, kyb)}
        checking={!!checking[docType]}
        error={checkErr[docType] || null}
        blocked={checkBlocked(docType, kyb, undefined, t)}
        onUpload={f => uploadKybDoc(docType, f)}
        onRemove={() => {
          patchKybDoc(docType, { s3Key: '', fileName: '', analysis: undefined, ack: false, note: '', status: undefined })
          setCheckErr(e => ({ ...e, [docType]: '' }))
        }}
        onCheck={() => {
          if (u?.s3Key) runCheck(docType, u)
        }}
        onPatch={p => patchKybDoc(docType, p)}
      />
    )
  }

  const onLogo = useCallback((l: { s3Key: string; url: string }) => {
    setLogoS3Key(l.s3Key)
    setLogoUrl(l.url)
  }, [])

  // ── Seal upload (owner-scoped branding asset, public) ────────────────────────
  async function uploadSeal(file: File) {
    setUploadingSeal(true)
    setBrandErr(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('kind', 'seal')
      const res = await fetch('/api/ecom/onboard/brand-upload', { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) {
        setBrandErr(data.error || t('onboard.upload.failedPlain'))
        return
      }
      setSealS3Key(data.s3Key)
      setSealUrl(data.url)
    } catch {
      setBrandErr(t('onboard.upload.networkError'))
    } finally {
      setUploadingSeal(false)
    }
  }

  // ── Bank details ────────────────────────────────────────────────────────────
  // Confirmed instantly by penny-drop where available; otherwise accepted on format and checked
  // by Razorpay when payouts are configured.
  async function verifyBank() {
    setBusy(true)
    setBankMsg(null)
    try {
      const res = await fetch('/api/ecom/bank/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountNumber: bank.accountNumber, ifsc: bank.ifsc, holderName: bank.holderName, upiId: bank.upiId || undefined }),
      })
      const data = await res.json()
      if (res.ok && (data.status === 'verified' || data.status === 'unverified')) {
        setBankVerified(true)
        setBankNameConfirmed(data.status === 'verified')
        setBankMsg({
          ok: true,
          text: data.status === 'verified' ? t('onboard.wizard.bankMsg.verified', { name: data.verifiedName ?? '' }) : t('onboard.wizard.bankMsg.saved'),
        })
      } else {
        setBankMsg({ ok: false, text: data.reason || data.error || t('onboard.wizard.bankMsg.failed') })
      }
    } catch {
      setBankMsg({ ok: false, text: t('onboard.upload.networkError') })
    } finally {
      setBusy(false)
    }
  }

  // ── Licences: what submit sends — the answers to the questions asked now and each required document ──
  const licencePlan = useMemo(() => compliancePlan(productCats), [productCats])
  const licences = useMemo(() => requiredDocs(licencePlan, compliance.answers), [licencePlan, compliance.answers])
  const compliancePayload = useMemo(() => {
    const answers = Object.fromEntries(
      planQuestions(licencePlan)
        .filter(q => typeof compliance.answers[q.id] === 'boolean')
        .map(q => [q.id, compliance.answers[q.id]])
    )
    const docs = Object.fromEntries(licences.map(({ doc }) => [doc, compliance.docs[doc]] as const).filter(([, u]) => !!u?.s3Key))
    return { answers, docs }
  }, [licencePlan, licences, compliance])

  // The first thing keeping the Store step from complete, in the order it shows them.
  const storeIssue = useMemo(() => {
    if (abroad && !storeCurrency) return t('onboard.region.issueCurrency')
    if (abroad && !storeZone) return t('onboard.region.issueZone')
    if (!displayName.trim()) return t('onboard.wizard.issue.storeName')
    if (effectiveSlug.length < 3) return t('onboard.wizard.issue.subdomain')
    if (!logoS3Key) return t('onboard.wizard.issue.logo')
    if (!productCats.length) return t('onboard.wizard.issue.sell')
    // Outside India only the restricted-goods question is asked: the licence catalogue is India's.
    const licence = abroad ? intlComplianceProblem(compliance.answers) : complianceProblem(productCats, compliance)
    return licence ? complianceText(licence, t) : storeDetailsProblem(details, t, country)
  }, [abroad, country, storeCurrency, storeZone, displayName, effectiveSlug, logoS3Key, productCats, compliance, details, t])

  // Our standard design over one that is paid for: asked once, here or by the submit route, which knows of a payment
  // made on another device.
  const leavePaid = useLeavePaid()
  const leftPaid = useRef(false)
  async function chooseSite(next: SiteMode, to = step) {
    if (next !== 'self') leftPaid.current = false
    else if (siteMode !== 'self' && paidSomething(studio)) {
      if (!(await leavePaid())) return
      leftPaid.current = true
    }
    setSiteMode(next)
    // Saved at once: a design paid for right after is never left without its choice on the draft.
    void (to === step ? autosave(step, undefined, next) : goTo(to, next))
  }

  // ── Final submit ─────────────────────────────────────────────────────────────
  async function submit(): Promise<void> {
    const domainIssue = domainPick ? contactText(domainContact, t, country) : null
    if (domainIssue) {
      showToast(t('onboard.wizard.domainContactProblem', { problem: domainIssue }), 'error')
      return
    }
    setBusy(true)
    try {
      // The submit route and the store's setup read the design's choice from the draft.
      await autosave(step)
      const res = await fetch('/api/ecom/onboard/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planSlug,
          billingInterval: interval,
          ...(computeEnabled && chosenSpec ? { compute: chosenSpec } : {}),
          extraServices,
          addons: pickedIds,
          displayName,
          slug: effectiveSlug,
          productCategories: productCats.join(', '),
          ...storeDetailsPayload(details, country),
          compliance: compliancePayload,
          ...(abroad ? intlKybPayload(kyb, country) : kybPayload(kyb)),
          dailyPayout,
          ownDelhivery,
          ownShiprocket,
          ownRazorpay,
          warehouse: wh,
          delhiveryToken: ownDelhivery ? delhiveryToken || undefined : undefined,
          shiprocketEmail: ownShiprocket ? shiprocketEmail.trim() || undefined : undefined,
          shiprocketPassword: ownShiprocket ? shiprocketPassword || undefined : undefined,
          razorpayKeyId: ownRazorpay ? rzpKeyId || undefined : undefined,
          razorpayKeySecret: ownRazorpay ? rzpKeySecret || undefined : undefined,
          razorpayWebhookSecret: ownRazorpay ? rzpWebhookSecret || undefined : undefined,
          ownerName: ownerFullName.trim(),
          mobile: mobile || undefined,
          logoS3Key: logoS3Key || undefined,
          sealS3Key: sealS3Key || undefined,
          legalsAccepted,
          restorePreviousData: restoreBackup && !restoreBackup.archive ? restoreOptIn : undefined,
          restore: restoreChoice,
          withoutDesign: leftPaid.current || undefined,
          domain: domainPick ? { name: domainPick.name, contact: domainContact } : undefined,
          // Only outside India: an Indian application stays exactly as it was. No Indian licences, couriers, Route
          // payouts or own Razorpay there (IntlOnboardSchema), whatever an earlier choice of country left set.
          ...(abroad
            ? {
                region: { country, currency: storeCurrency ?? undefined, timeZone: storeZone ?? undefined },
                compliance: { answers: { [RESTRICTED_QUESTION]: compliance.answers[RESTRICTED_QUESTION] }, docs: {} },
                dailyPayout: false,
                ownDelhivery: false,
                ownShiprocket: false,
                ownRazorpay: false,
                delhiveryToken: undefined,
                shiprocketEmail: undefined,
                shiprocketPassword: undefined,
                razorpayKeyId: undefined,
                razorpayKeySecret: undefined,
                razorpayWebhookSecret: undefined,
              }
            : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        // The design chosen in Your site isn't paid for (another tab changed it, say): back to that step.
        if (data.code === 'design_unpaid') {
          showToast(t('onboard.wizard.issue.designUnpaid'), 'error')
          void goTo(stepIndex('site'))
          return
        }
        if (data.code === 'design_unused') {
          leftPaid.current = await leavePaid(data.error)
          if (leftPaid.current) return await submit()
          void goTo(stepIndex(siteBack ? 'store' : 'site'))
          return
        }
        showToast(data.code === 'signup_country_closed' ? t('onboard.region.closed') : data.error || t('onboard.wizard.submitFailed'), 'error')
        return
      }
      if (data.domainError) showToast(t('onboard.wizard.domainNotReserved', { error: data.domainError }), 'info')
      trackStoreApplication({ slug: planSlug, name: selectedPlan?.name, monthlyPrice: monthly, interval })
      // Application submitted → tenant is pending_approval (NOT paid/live). Stay in the onboard
      // flow, which shows the 'under review' → payment states. Only a live store goes to /dashboard.
      router.push(upgrade ? '/dashboard/add-store' : '/onboard')
      router.refresh()
    } catch {
      showToast(t('onboard.upload.networkError'), 'error')
    } finally {
      setBusy(false)
    }
  }

  // Prefill the domain's registrant contact from what the wizard collected, once.
  useEffect(() => {
    if (step !== REVIEW || !domainPick || domainContact.email) return
    // Abroad: the store's country, and the pickup address (else the business's) in parts.
    const place = abroad ? (wh.address ?? kyb.intlKyb ?? null) : null
    setDomainContact({
      ...EMPTY_CONTACT,
      ...defaultContact({
        ownerName: ownerFullName,
        email: owner.email,
        mobile,
        businessName: kyb.bizName,
        businessType: bizType,
        businessAddress: bizAddress,
        warehouse: wh,
        ...(abroad ? { country, address: place && { line: addressLineOf(place), city: place.city, region: place.region, postcode: place.postcode } } : {}),
      }),
    } as DomainContact)
  }, [step, domainPick, domainContact.email, ownerFullName, owner.email, mobile, kyb.bizName, bizType, bizAddress, wh, abroad, country, kyb.intlKyb])

  // The phone is typed once (Store step): an empty seller phone and owner's mobile start from it on entering their step.
  // Likewise the store's name, address and the owner's name start the Business step's trade name, address and signatory.
  // Outside India a phone is any number with its country code, and the pickup address starts from the business's.
  const phoneOk = (v: string) => (abroad ? isE164(v) : IN_MOBILE.test(v))
  const storeMobile = phoneOk(details.contact.phone) ? details.contact.phone : ''
  const sellerMobile = phoneOk(wh.sellerPhone ?? '') ? (wh.sellerPhone as string) : ''
  useEffect(() => {
    if (key === 'warehouse' && storeMobile) setWh((w: typeof wh) => (w.sellerPhone ? w : { ...w, sellerPhone: storeMobile }))
    if (key === 'warehouse' && abroad && kyb.intlKyb?.line1) {
      const { taxId: _taxId, ...business } = kyb.intlKyb
      setWh((w: typeof wh) => (w.address ? w : withPickupAddress(w, country, business)))
    }
    if (key === 'branding' && (storeMobile || sellerMobile)) setMobile((m: string) => m || storeMobile || sellerMobile)
    if (key === 'business')
      setKyb(k => {
        const next = prefillBusiness(k, { storeName: displayName, ownerName: ownerFullName, address: abroad ? null : details.contact })
        return abroad ? prefillIntl(next, details.contact) : next
      })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps -- on entering a step only: a cleared field stays clear

  // ── Can proceed? ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const pin = wh.originPincode.replace(/\D/g, '')
    if (abroad || pin.length !== 6) {
      setPinCheck({ state: 'idle', msg: '' })
      return
    }
    let cancelled = false
    setPinCheck({ state: 'checking', msg: t('onboard.wizard.pin.checking') })
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/ecom/onboard/pincode?pin=${pin}`)
        const d = await res.json()
        if (cancelled) return
        if (d.error) setPinCheck({ state: 'warn', msg: d.error })
        else if (!d.serviceable) setPinCheck({ state: 'bad', msg: t('onboard.wizard.pin.notServed') })
        else if (!d.pickup) setPinCheck({ state: 'bad', msg: t('onboard.wizard.pin.noPickup') })
        else
          setPinCheck({
            state: 'ok',
            msg: [t('onboard.wizard.pin.available'), d.district, d.cod ? t('onboard.wizard.pin.cod') : t('onboard.wizard.pin.prepaid')].filter(Boolean).join(' · '),
          })
      } catch {
        // Never block onboarding on our own check being unreachable.
        if (!cancelled) setPinCheck({ state: 'warn', msg: t('onboard.wizard.pin.unreachable') })
      }
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [wh.originPincode, abroad, t])

  const siteGapNow = siteBack ? null : siteGap(siteMode, studio)
  /** Whether a step has what it needs; Continue follows the current one, Review checks them all. */
  function stepDone(k: WizardStepKey): boolean {
    switch (k) {
      // The configurator reports on the Plan step; resumed past it, the server checks the size at submit.
      case 'plan':
        return !waitlisted && !!planSlug && (compute ? compute.valid : step !== S.plan)
      case 'store':
        return !storeIssue
      case 'site':
        return !siteGapNow
      case 'business':
        return abroad ? !intlBusinessIssue(kyb, country) : !businessIssue(kyb)
      // A GSTIN only when registered: a business below the threshold says why and uploads a registration proof
      // instead (one tenant without GST once pasted the platform's own GSTIN to get past this step).
      case 'gst':
        return abroad || !gstIssue(kyb)
      case 'warehouse':
        if (abroad) return intlPickupDone(wh, country)
        return (
          /^\d{6}$/.test(wh.originPincode.replace(/\D/g, '')) &&
          /^[6-9]\d{9}$/.test(wh.sellerPhone.replace(/\D/g, '').slice(-10)) &&
          wh.sellerAddress.trim().length > 5 &&
          pinCheck.state !== 'bad'
        )
      // Outside India payouts are manual (PayoutsStep): nothing to add.
      case 'bank':
        return abroad || bankVerified
      case 'branding':
        return ownerFullName.trim().length >= 2 && (abroad ? isE164(mobile) : /^[6-9]\d{9}$/.test(mobile.replace(/\D/g, '').slice(-10))) && legalsAccepted
      default:
        return true
    }
  }
  const canNext = () => stepDone(key)
  /** What keeps a step from done, for the steps that can say. */
  const issueOf = (k: WizardStepKey): string | null =>
    k === 'store'
      ? storeIssue
      : k === 'business'
        ? abroad
          ? intlBusinessIssue(kyb, country, t)
          : businessIssue(kyb, t)
        : k === 'gst' && !abroad
          ? gstIssue(kyb, t)
          : k === 'site' && siteGapNow === 'choose'
            ? t('onboard.wizard.issue.siteChoose')
            : k === 'site' && siteGapNow === 'pay'
              ? studio.pay === 'theme'
                ? t('onboard.wizard.issue.sitePayOrTheme')
                : t('onboard.wizard.issue.sitePay')
              : null
  const stepIssue = issueOf(key)
  // A theme or the AI's design chosen and not paid for, or none chosen: the standard design is one click away. With a
  // theme paid for and the AI's design not, that theme is.
  const standardWay = key === 'site' && (siteGapNow === 'choose' || siteGapNow === 'pay')
  const themeWay = siteGapNow === 'pay' && studio.pay === 'theme'

  const isLast = step === REVIEW
  // At Review: earlier steps still missing something (a draft from before the Store step asked for licences, say). Your
  // site waits quietly while the studio is read.
  const unfinished = isLast ? WIZARD_STEPS.filter(s => s.id < REVIEW && !stepDone(s.key) && !(s.key === 'site' && siteGapNow === 'wait')) : []
  const designPaid = !siteBack && designPaidFor(siteMode, studio)
  /** Review's "Your site" row: which design, and that it is paid for. */
  function siteRow(): string {
    const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ')
    const paid = designPaid && t('onboard.wizard.value.designPaid')
    if (siteBack) return t('onboard.wizard.value.siteRestored')
    if (!siteMode) return '—'
    if (siteMode === 'self') return t('onboard.wizard.value.siteStandard')
    if (studio.ready)
      return join(
        studio.themed
          ? studio.style
            ? t('onboard.wizard.value.siteThemed', { style: studio.style, count: studio.pages })
            : t('onboard.wizard.value.siteReadyMade', { count: studio.pages })
          : join(t('onboard.wizard.value.siteStudio', { count: studio.pages }), studio.style),
        paid
      )
    if (studio.building) return join(t('onboard.wizard.value.siteAiPaid'), studio.style, paid)
    if (siteGapNow === 'pay') return t('onboard.wizard.value.siteUnpaid')
    if (siteMode === 'theme') return join(t('onboard.wizard.value.siteDefault'), paid)
    if (studio.pay === 'paid') return join(studio.aiOut ? t('onboard.wizard.value.siteAiPaidBack') : join(t('onboard.wizard.value.siteAiUnfinished'), paid), studio.style)
    return join(t('onboard.wizard.value.siteAi'), studio.saved && studio.style)
  }

  const steps = localizeSteps(STEPS, t, abroad).map(s => (s.icon === 'site' && studio.building ? { ...s, busy: true } : s))
  useEffect(() => {
    if (abroad && step === S.gst) setStep(S.gst + 1)
  }, [abroad, step])
  const entityLabel = ENTITY_TYPES.some(e => e.id === kyb.entityType) ? t(`onboard.entityType.${camel(kyb.entityType)}`) : undefined
  // i18n-keys: controller.ecom.onboard.gstExempt.*
  const exemptLabel = GST_EXEMPT_REASONS.some(r => r.id === kyb.gstExemptReason) ? t(`onboard.gstExempt.${camel(kyb.gstExemptReason)}`) : undefined
  const legalLink = (href: string) => function LegalLink(chunks: ReactNode) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="org-burgundy-text font-medium hover:underline">
        {chunks}
      </a>
    )
  }
  const legals = {
    agreement: legalLink(`/legal/${merchantAgreementSlug(country)}`),
    terms: legalLink('/legal/terms-and-conditions'),
    privacy: legalLink('/legal/privacy-policy'),
  }

  const headKey = abroad && (INTL_STEPS.includes(key) || key === 'review') ? `onboard.intl.head.${key}` : `onboard.wizard.head.${key}`

  return (
    <OnboardShell
      owner={owner}
      heading={upgrade ? t('onboard.wizard.addStoreTo', { name: upgrade.displayName }) : t('onboard.wizard.launch')}
      subheading={t('onboard.wizard.goLive', { count: STEPS.length })}
      steps={steps}
      current={step}
      reachable={furthest}
      onSelect={i => goTo(i)}
      saving={saving}
    >
      <div className="w-full min-w-0">
        {/* The welcome gift is about the site's design: none once a design is chosen or paid for. */}
        {!siteMode && !siteBack && !paidSomething(studio) && <GiftCard seen={giftSeen} onSeen={onGiftSeen} />}
        {/* Your site and Review show the build themselves. */}
        <SiteBuildBanner hidden={buildBannerHidden(siteMode ?? 'self', key)} onOpen={() => void goTo(stepIndex('site'))} onView={onStudioView} />
        <StepSlide index={step}>
        <PageHeader
          eyebrow={t('onboard.wizard.stepOf', { step: step + 1, total: STEPS.length })}
          // i18n-keys: controller.ecom.onboard.wizard.head.*, controller.ecom.onboard.intl.head.*
          title={t(`${headKey}.title`)}
          description={t(`${headKey}.description`, { amount: formatPlatformMoney(1, { fractionDigits: 0 }) })}
          actions={key === 'site' && siteMode === 'ai' && !siteBack ? <FreeChip free={studio.free} pay={studio.pay} /> : undefined}
        />

          {/* ── Restore banner (returning owner with a prior backup) ── */}
          {restoreBackup?.archive && step <= S.store && (
            <div className={`${noteCls} org-peach mb-6`}>
              <div className="font-semibold text-foreground">{t('onboard.wizard.restore.keptTitle')}</div>
              <p className="text-foreground-secondary mt-1">
                {t('onboard.wizard.restore.keptBody', {
                  name: restoreBackup.archive.displayName || restoreBackup.archive.slug,
                  closed: day(restoreBackup.capturedAt),
                  until: day(restoreBackup.archive.expiresAt),
                  slug: restoreBackup.archive.slug,
                })}
              </p>
              <div className="mt-3 flex flex-col gap-2">
                {/* i18n-keys: controller.ecom.onboard.wizard.restore.items.* */}
                {RESTORE_ITEMS.filter(i => restoreBackup.archive![i]).map(i => (
                  <label key={i} className="inline-flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restorePick[i]}
                      onChange={e => setRestorePick(p => ({ ...p, [i]: e.target.checked }))}
                      className="mt-0.5 w-4 h-4 rounded accent-accent-600"
                    />
                    <span>
                      <span className="font-medium text-foreground">{t(`onboard.wizard.restore.items.${i}.label`)}</span>
                      <span className="block text-foreground-secondary text-xs">{t(`onboard.wizard.restore.items.${i}.what`)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {restoreBackup && !restoreBackup.archive && step <= S.store && (
            <div className={`${noteCls} org-peach mb-6`}>
              <div className="font-semibold text-foreground">{t('onboard.wizard.restore.foundTitle')}</div>
              <p className="text-foreground-secondary mt-1">
                {t('onboard.wizard.restore.foundBody', {
                  date: formatDate(restoreBackup.capturedAt, locale, { ...NUMERIC_DATE, hour: 'numeric', minute: '2-digit', second: '2-digit' }),
                })}
              </p>
              <label className="mt-3 inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={restoreOptIn}
                  onChange={e => setRestoreOptIn(e.target.checked)}
                  className="w-4 h-4 rounded accent-accent-600"
                />
                <span className="font-medium text-foreground">{t('onboard.wizard.restore.restoreMine')}</span>
              </label>
            </div>
          )}

          {/* ── Plan ── */}
          {key === 'plan' && (
            <div>
              <Card title={t('onboard.region.card')} className="mb-6">
                <label htmlFor="onboard-country" className={fieldLabel}>{t('onboard.region.country')}</label>
                <AdminSelect id="onboard-country" value={country} onChange={pickCountry} options={countryOptions} hint={t('onboard.region.countryHint')} />
              </Card>
              {onWaitlist ? (
                <div className={`${noteCls} org-peach`} role="status" aria-live="polite">
                  <div className="font-semibold text-foreground">{t('onboard.region.waitlistTitle')}</div>
                  <p className="text-foreground-secondary mt-1">{t('onboard.region.waitlistBody', { country: countryName(country), email: owner.email })}</p>
                  <p className="text-foreground-secondary mt-1">{t('onboard.region.waitlistHome', { country: countryName(HOME_COUNTRY) })}</p>
                </div>
              ) : (
              <>
              {reusingPreviousDetails && (
                <div className="mb-6 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated px-5 max-md:px-4 py-3">
                  <p className="text-sm text-foreground">
                    {t('onboard.wizard.plan.carriedTitle')}
                  </p>
                  <p className="text-xs text-foreground-muted mt-1">
                    {t('onboard.wizard.plan.carriedBody')}
                  </p>
                </div>
              )}
              {/* Unboxed below sm: the configurator's own cards need the width. */}
              <Card title={t('onboard.wizard.plan.card')} className="max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
              <div className="space-y-6">
              <Segmented<Interval> ariaLabel={t('onboard.wizard.plan.intervalAria')} value={interval} onChange={setInterval}
                options={[{ value: 'monthly', label: t('onboard.wizard.plan.monthly') }, { value: 'yearly', label: t('onboard.wizard.plan.yearly'), ...(yearlyMonths < 12 ? { count: t('pricing.book.saveMonths', { count: 12 - yearlyMonths }) } : {}) }]} />
              <ComputeConfigurator
                planSlug={planSlug}
                onPlanChange={setPlanSlug}
                value={compute?.spec ?? init.computeSpec ?? null}
                onChange={setCompute}
                india={!abroad}
                coupon={{ interval, addons: pickedIds, version: couponVersion, onCoupon: setCoupon }}
              />
              </div>
              </Card>
              {(totalMonth != null || pickedIds.length > 0) && (
                <Reveal className="relative mt-4 overflow-hidden rounded-2xl max-md:rounded-xl org-burgundy-bg p-6 max-md:px-4 sm:p-7">
                  <Zari className="absolute inset-x-0 top-0" />
                  <div className="text-xs font-bold" style={{ color: 'var(--org-gold-soft)' }}>{t('compute.row.plan')}</div>
                  {selectedPlan && <div className="mt-1 font-display text-2xl font-black break-words">{selectedPlan.name}</div>}
                  {shownCharge != null && (
                    <div className="mt-2">
                      {shownList != null && shownList > shownCharge && <ListPrice list={shownList} price={shownCharge} money={inr} style={SOFT_WHITE} />}
                      <CountUp value={shownCharge} format="inr" duration={0.6} className="font-display text-4xl font-black" />
                      <p className="mt-1 text-sm" style={SOFT_WHITE}>{[priceLabel, usd].filter(Boolean).join(' · ')}</p>
                    </div>
                  )}
                  {interval === 'yearly' && yearCharge != null && (
                    <p className="mt-3 text-sm" style={SOFT_WHITE}>
                      {abroad
                        ? t.rich('onboard.intl.plan.billedYearly', { price: inr(yearCharge), months: yearlyMonths, b: chunks => <span className="font-semibold text-white">{chunks}</span> })
                        : t.rich('onboard.wizard.plan.billedYearly', { price: inr(yearCharge), months: yearlyMonths, b: chunks => <span className="font-semibold text-white">{chunks}</span> })}
                    </p>
                  )}
                  {pickedIds.length > 0 && (
                    <p className="mt-2 text-sm" style={SOFT_WHITE}>
                      {t.rich('onboard.wizard.plan.addonsFromWallet', { price: inr(addonsMonth), b: chunks => <span className="font-semibold text-white">{chunks}</span> })}
                    </p>
                  )}
                  {totalMonth != null && <div style={SOFT_WHITE}><PlanCouponLine coupon={coupon} className="mt-3" /></div>}
                </Reveal>
              )}
              <CouponField from="plan" kinds={['plan', 'addon', 'wallet_credit']} onChange={() => setCouponVersion(v => v + 1)} className="mt-4" />
              {offered.length > 0 && (
                <Card title={t('onboard.wizard.plan.addons')} className="mt-4">
                  <div role="group" aria-label={t('onboard.wizard.plan.addons')} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {offered.map(a => {
                      const on = addonIds.includes(a.id)
                      return (
                        <button
                          key={a.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setAddonIds(on ? addonIds.filter(x => x !== a.id) : [...addonIds, a.id])}
                          className={`ecom-lift ecom-focus relative flex min-w-0 flex-col justify-start rounded-2xl max-md:rounded-xl p-5 text-start ${on ? 'org-burgundy-bg' : 'org-sand'}`}
                        >
                          <span className={`block pe-8 text-sm font-semibold break-words ${on ? 'text-white' : 'text-foreground'}`}>{ADDON_INFO[a.id].name}</span>
                          {/* i18n-keys: controller.ecom.onboard.wizard.addon.* */}
                          <span className={`mt-1 block text-xs ${on ? '' : 'text-foreground-secondary'}`} style={on ? SOFT_WHITE : undefined}>{t(`onboard.wizard.addon.${camel(a.id)}.benefit`)}</span>
                          <span className={`mt-3 block text-sm font-semibold ${on ? 'text-white' : 'text-foreground'}`}>
                            {inr(a.priceInr)}<span className={`font-normal ${on ? '' : 'text-foreground-muted'}`} style={on ? SOFT_WHITE : undefined}>{t('onboard.wizard.plan.perMonth')}</span>
                          </span>
                          {on && <span className="mt-2 block" style={SOFT_WHITE}><AddonCouponNote coupon={coupon?.addons.find(c => c.id === a.id)} /></span>}
                          {on && <PopCheck className="absolute end-4 top-4 h-6 w-6 bg-[var(--org-gold)] text-[var(--org-band)]" iconClassName="h-3.5 w-3.5" />}
                        </button>
                      )
                    })}
                  </div>
                  <p className="mt-4 text-xs text-foreground-muted">
                    {t('onboard.wizard.plan.addonsNote')}
                    {pickedIds.includes('messaging') && ` ${t('onboard.wizard.plan.messagingNote')}`}
                  </p>
                </Card>
              )}
              </>
              )}
            </div>
          )}

          {/* ── Store ── */}
          {key === 'store' && (
            <StoreStep
              upgrade={!!upgrade}
              displayName={displayName}
              onDisplayName={setDisplayName}
              slug={effectiveSlug}
              onSlug={v => {
                setSlugEdited(true)
                setSlug(storeSlug(v))
              }}
              categories={productCats}
              onCategories={setProductCats}
              logo={{ s3Key: logoS3Key, url: logoUrl }}
              onLogo={onLogo}
              details={details}
              onDetails={setDetails}
              compliance={compliance}
              onCompliance={setCompliance}
              domainPick={domainPick}
              onDomainPick={setDomainPick}
              region={abroad ? { country, currency: storeCurrency, timeZone: storeZone, onCurrency: setRegionCurrency, onTimeZone: setRegionZone } : null}
            />
          )}

          {/* ── Business ── */}
          {key === 'business' &&
            (abroad ? <IntlBusinessStep country={country} value={kyb} onChange={setKyb} renderDoc={renderDoc} /> : <BusinessStep value={kyb} onChange={setKyb} renderDoc={renderDoc} />)}

          {/* ── GST ── */}
          {key === 'gst' && !abroad && <GstStep value={kyb} onChange={setKyb} renderDoc={renderDoc} />}

          {/* ── Warehouse ── */}
          {key === 'warehouse' && abroad && (
            <Card>
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="wh-seller-name" className={lbl}>{t('onboard.wizard.warehouse.sellerName')}</label>
                    <input id="wh-seller-name" className={inp} maxLength={120} value={wh.sellerName} onChange={e => setWh({ ...wh, sellerName: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="wh-seller-phone" className={lbl}>{t('onboard.wizard.warehouse.sellerPhone')}</label>
                    <IntlPhoneInput id="wh-seller-phone" country={country} value={wh.sellerPhone} onChange={v => setWh({ ...wh, sellerPhone: v })} />
                    <p className="mt-1 text-xs text-foreground-muted"><PhoneHint country={country} /></p>
                  </div>
                </div>
                <IntlAddressFields id="wh-addr" country={country} value={wh.address ?? EMPTY_ADDRESS} onChange={a => setWh(withPickupAddress(wh, country, a))} />
                <p className="text-xs text-foreground-muted">{t('onboard.intl.warehouse.carrierNote')}</p>
              </div>
            </Card>
          )}
          {key === 'warehouse' && !abroad && (
            <Card>
              <div className="space-y-4">
                <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 xl:grid-cols-5">
                  <div>
                    <label htmlFor="wh-pincode" className={lbl}>{t('onboard.wizard.warehouse.originPincode')}</label>
                    <input
                      id="wh-pincode"
                      className={inp}
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength={6}
                      value={wh.originPincode}
                      onChange={e => setWh({ ...wh, originPincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {pinCheck.state !== 'idle' && (
                      <p
                        key={pinCheck.state}
                        className={`text-xs mt-1 break-words motion-safe:animate-fade-in ${
                          pinCheck.state === 'ok'
                            ? 'org-sage-text'
                            : pinCheck.state === 'bad'
                              ? 'text-red-700'
                              : 'text-foreground-muted'
                        }`}
                      >
                        {pinCheck.msg}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="wh-pickup" className={lbl}>{t('onboard.wizard.warehouse.pickupName')}</label>
                    <input
                      id="wh-pickup"
                      className={inp}
                      value={wh.pickupLocation}
                      onChange={e => setWh({ ...wh, pickupLocation: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="wh-seller-name" className={lbl}>{t('onboard.wizard.warehouse.sellerName')}</label>
                    <input
                      id="wh-seller-name"
                      className={inp}
                      value={wh.sellerName}
                      onChange={e => setWh({ ...wh, sellerName: e.target.value })}
                    />
                  </div>
                  <div className="xl:col-span-2">
                    <label htmlFor="wh-seller-phone" className={lbl}>{t('onboard.wizard.warehouse.sellerPhone')}</label>
                    <PhoneInput id="wh-seller-phone" countries={['IN']} value={wh.sellerPhone} onChange={v => setWh({ ...wh, sellerPhone: v })} inputClassName={`${inp} min-w-0 flex-1`} />
                  </div>
                </div>
                <div>
                  <label htmlFor="wh-address" className={lbl}>{t('onboard.wizard.warehouse.address')}</label>
                  <textarea
                    id="wh-address"
                    className={`${inp} h-24 resize-none`}
                    value={wh.sellerAddress}
                    onChange={e => setWh({ ...wh, sellerAddress: e.target.value })}
                  />
                </div>
                <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary transition-colors">
                  <input
                    type="checkbox"
                    checked={dailyPayout}
                    onChange={e => setDailyPayout(e.target.checked)}
                    className="w-4 h-4 shrink-0 rounded accent-accent-600"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-foreground">{t('onboard.wizard.warehouse.daily')}</div>
                    <div className="text-xs text-foreground-muted">{t('onboard.wizard.warehouse.dailyHint')}</div>
                  </div>
                </label>
                <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary transition-colors">
                  <input
                    type="checkbox"
                    checked={ownDelhivery}
                    onChange={e => setOwnDelhivery(e.target.checked)}
                    className="w-4 h-4 shrink-0 rounded accent-accent-600"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-foreground">{t('onboard.wizard.warehouse.ownDelhivery')}</div>
                    <div className="text-xs text-foreground-muted">{t('onboard.wizard.warehouse.ownDelhiveryHint')}</div>
                  </div>
                </label>
                {ownDelhivery && (
                  <div className="space-y-2 rounded-xl border border-border-default bg-surface p-4">
                    <p className="text-xs text-foreground-muted">
                      {t('onboard.wizard.warehouse.tokenIntro')}
                    </p>
                    <div>
                      <label htmlFor="wh-delhivery-token" className={lbl}>{t('onboard.wizard.warehouse.tokenLabel')}</label>
                      <input
                        id="wh-delhivery-token"
                        className={inp}
                        type="password"
                        autoComplete="off"
                        value={delhiveryToken}
                        onChange={e => setDelhiveryToken(e.target.value.trim())}
                      />
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary transition-colors">
                  <input
                    type="checkbox"
                    checked={ownShiprocket}
                    onChange={e => setOwnShiprocket(e.target.checked)}
                    className="w-4 h-4 shrink-0 rounded accent-accent-600"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-foreground">{t('onboard.wizard.warehouse.ownShiprocket')}</div>
                    <div className="text-xs text-foreground-muted">{t('onboard.wizard.warehouse.ownShiprocketHint')}</div>
                  </div>
                </label>
                {ownShiprocket && (
                  <div className="space-y-2 rounded-xl border border-border-default bg-surface p-4">
                    <p className="text-xs text-foreground-muted">{t('onboard.wizard.warehouse.shiprocketIntro')}</p>
                    <div>
                      <label htmlFor="wh-shiprocket-email" className={lbl}>{t('onboard.wizard.warehouse.shiprocketEmail')}</label>
                      <input
                        id="wh-shiprocket-email"
                        className={inp}
                        type="email"
                        autoComplete="off"
                        value={shiprocketEmail}
                        onChange={e => setShiprocketEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="wh-shiprocket-password" className={lbl}>{t('onboard.wizard.warehouse.shiprocketPassword')}</label>
                      <input
                        id="wh-shiprocket-password"
                        className={inp}
                        type="password"
                        autoComplete="off"
                        value={shiprocketPassword}
                        onChange={e => setShiprocketPassword(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* ── Bank ── */}
          {key === 'bank' && abroad && <PayoutsStep />}
          {key === 'bank' && !abroad && (
            <Card>
              <div className="space-y-4">
                {bankOnFile ? (
                  <div className="rounded-xl border border-[var(--org-sage-deep)] org-sage p-4 motion-safe:animate-fade-in">
                    <div className="flex items-center gap-2 text-sm font-semibold org-sage-text">
                      <CheckMark className="w-4 h-4 shrink-0" /> {t('onboard.wizard.bank.onFile')}
                    </div>
                    <div className="mt-2 text-sm text-foreground space-y-0.5 break-all">
                      <div>{bank.holderName}</div>
                      <div className="font-mono text-xs">
                        •••• {String(bank.accountNumber).slice(-4)} · {bank.ifsc}
                      </div>
                      {bank.upiId && <div className="font-mono text-xs">UPI {bank.upiId}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setBankOnFile(false)
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                        setBankMsg(null)
                        setBank({ accountNumber: '', ifsc: '', holderName: '', upiId: '' })
                      }}
                      className="mt-3 min-h-11 md:min-h-0 text-xs font-semibold text-foreground-secondary hover:text-foreground underline"
                    >
                      {t('onboard.wizard.bank.useDifferent')}
                    </button>
                  </div>
                ) : (
                <>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="col-span-full sm:col-span-2">
                    <label htmlFor="bank-holder" className={lbl}>{t('onboard.wizard.bank.holder')}</label>
                    <input
                      id="bank-holder"
                      className={inp}
                      value={bank.holderName}
                      disabled={bankVerified}
                      onChange={e => {
                        setBank({ ...bank, holderName: e.target.value })
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="bank-account" className={lbl}>{t('onboard.wizard.bank.number')}</label>
                    <input
                      id="bank-account"
                      className={inp}
                      value={bank.accountNumber}
                      disabled={bankVerified}
                      onChange={e => {
                        setBank({ ...bank, accountNumber: e.target.value })
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="bank-ifsc" className={lbl}>{t('onboard.wizard.bank.ifsc')}</label>
                    <input
                      id="bank-ifsc"
                      className={inp}
                      value={bank.ifsc}
                      disabled={bankVerified}
                      onChange={e => {
                        setBank({ ...bank, ifsc: e.target.value.toUpperCase() })
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                      }}
                    />
                  </div>
                  <div className="col-span-full sm:col-span-2">
                    <label htmlFor="bank-upi" className={lbl}>
                      {t('onboard.wizard.bank.upiId')} <span className="text-foreground-muted font-normal">{t('onboard.field.optional')}</span>
                    </label>
                    <input
                      id="bank-upi"
                      className={inp}
                      value={bank.upiId}
                      disabled={bankVerified}
                      placeholder="yourstore@okaxis"
                      autoCapitalize="none"
                      onChange={e => {
                        setBank({ ...bank, upiId: e.target.value.trim() })
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                      }}
                    />
                    <p key={String(upiIdOk)} className={`mt-1 text-xs ${upiIdOk ? 'text-foreground-muted' : 'text-red-700 motion-safe:animate-fade-in'}`}>
                      {upiIdOk ? t('onboard.wizard.bank.upiHint') : t('onboard.wizard.bank.upiBad')}
                    </p>
                  </div>
                </div>

                {!bankVerified ? (
                  <button
                    type="button"
                    onClick={verifyBank}
                    disabled={busy || !bank.holderName || bank.accountNumber.length < 9 || bank.ifsc.length !== 11 || !upiIdOk}
                    className={`${primaryBtn} w-full sm:w-auto`}
                  >
                    {busy ? t('onboard.wizard.bank.saving') : t('onboard.wizard.bank.save')}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 org-sage-text text-sm font-semibold motion-safe:animate-fade-in">
                    <CheckMark className="w-4 h-4 shrink-0" /> {bankNameConfirmed ? t('onboard.wizard.bank.verifiedState') : t('onboard.wizard.bank.savedState')}
                    <button
                      type="button"
                      onClick={() => {
                        setBankVerified(false)
                        setBankNameConfirmed(false)
                        setBankMsg(null)
                      }}
                      className="ms-2 min-h-11 px-2 md:min-h-0 sm:px-0 text-xs text-foreground-muted hover:text-foreground font-normal"
                    >
                      {t('onboard.wizard.bank.change')}
                    </button>
                  </div>
                )}
                {bankMsg && (
                  <p
                    className={`text-sm break-words motion-safe:animate-fade-in ${bankMsg.ok ? 'org-sage-text' : 'text-red-700'}`}
                  >
                    {bankMsg.text}
                  </p>
                )}
                </>
                )}

                <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary transition-colors">
                  <input
                    type="checkbox"
                    checked={ownRazorpay}
                    onChange={e => setOwnRazorpay(e.target.checked)}
                    className="w-4 h-4 shrink-0 rounded accent-accent-600"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-foreground">{t('onboard.wizard.bank.ownRazorpay')}</div>
                    <div className="text-xs text-foreground-muted">{t('onboard.wizard.bank.ownRazorpayHint')}</div>
                  </div>
                </label>

                {ownRazorpay && (
                  <div className="space-y-4 rounded-xl border border-border-default bg-surface p-4">
                    <p className="text-xs text-foreground-muted">
                      {t('onboard.wizard.bank.razorpayIntro')}
                    </p>
                    <div>
                      <label htmlFor="rzp-key-id" className={lbl}>{t('onboard.wizard.bank.keyId')}</label>
                      <input
                        id="rzp-key-id"
                        className={inp}
                        value={rzpKeyId}
                        onChange={e => setRzpKeyId(e.target.value.trim())}
                      />
                    </div>
                    <div>
                      <label htmlFor="rzp-key-secret" className={lbl}>{t('onboard.wizard.bank.keySecret')}</label>
                      <input
                        id="rzp-key-secret"
                        className={inp}
                        type="password"
                        autoComplete="off"
                        value={rzpKeySecret}
                        onChange={e => setRzpKeySecret(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="rzp-webhook-secret" className={lbl}>
                        {t('onboard.wizard.bank.webhookSecret')} <span className="text-foreground-muted font-normal">{t('onboard.field.optional')}</span>
                      </label>
                      <input
                        id="rzp-webhook-secret"
                        className={inp}
                        type="password"
                        autoComplete="off"
                        value={rzpWebhookSecret}
                        onChange={e => setRzpWebhookSecret(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* ── Branding & legals ── */}
          {key === 'branding' && (
            <Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
              <div className="mb-6">
                <label htmlFor="owner-name" className={lbl}>{t('onboard.wizard.branding.fullName')}</label>
                <input
                  id="owner-name"
                  className={inp}
                  autoComplete="name"
                  maxLength={200}
                  value={ownerFullName}
                  onChange={e => setOwnerFullName(e.target.value)}
                />
                <p className="text-xs text-foreground-muted mt-1">
                  {t('onboard.wizard.branding.fullNameHint')}
                </p>
              </div>

              <div className="mb-6">
                <label htmlFor="owner-mobile" className={lbl}>{t('onboard.wizard.branding.mobileNumber')}</label>
                {abroad ? (
                  <IntlPhoneInput id="owner-mobile" country={country} value={mobile} onChange={setMobile} />
                ) : (
                  <PhoneInput id="owner-mobile" countries={['IN']} value={mobile} onChange={setMobile} inputClassName={`${inp} min-w-0 flex-1`} />
                )}
                <p className="text-xs text-foreground-muted mt-1">{abroad ? t('onboard.intl.mobileHint') : t('onboard.wizard.branding.mobileHint')}</p>
              </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <div>
                  <span className={lbl}>{t('onboard.wizard.branding.seal')}</span>
                  <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-default bg-surface p-4 cursor-pointer hover:border-accent-500 focus-within:border-accent-500 transition-colors min-h-[112px] ${uploadingSeal ? 'ecom-shimmer' : ''}`}>
                    {sealUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={sealUrl} alt={t('onboard.wizard.branding.sealAlt')} className="max-h-16 max-w-full object-contain motion-safe:animate-fade-in" />
                    ) : (
                      <span className="text-xs text-foreground-muted text-center">{uploadingSeal ? t('onboard.upload.uploading') : t('onboard.wizard.branding.uploadSeal')}</span>
                    )}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp"
                      className="sr-only"
                      aria-label={t('onboard.wizard.branding.sealAria')}
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) uploadSeal(f)
                      }}
                    />
                  </label>
                  {sealS3Key && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs org-sage-text">
                      <PopCheck className="h-4 w-4 bg-[var(--org-sage-deep)] text-white" iconClassName="h-2.5 w-2.5" />
                      {t('onboard.wizard.branding.sealUploaded')}
                    </p>
                  )}
                </div>
                <p className="self-center text-xs text-foreground-muted">
                  {t('onboard.wizard.branding.sealHint')}
                </p>
              </div>
              {brandErr && <p className={`${errorCls} mb-4 break-words`}>{brandErr}</p>}

              <label className="flex items-start gap-3 rounded-xl border border-border-default bg-surface p-4 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 shrink-0"
                  checked={legalsAccepted}
                  onChange={e => setLegalsAccepted(e.target.checked)}
                />
                <span className="min-w-0 text-sm text-foreground-secondary">
                  {abroad ? t.rich('onboard.intl.agree', legals) : t.rich('onboard.wizard.branding.agree', legals)}
                </span>
              </label>
            </Card>
          )}

          {key === 'site' && siteBack && <p className={`${noteCls} org-peach text-foreground`}>{t('onboard.wizard.restore.siteBack')}</p>}
          {key === 'site' && !siteBack && (
            <SiteStudio
              mode={siteMode}
              onModeChange={next => void chooseSite(next)}
              storeName={displayName}
              logoUrl={logoUrl || null}
              categories={productCats}
              onSummary={onStudioSummary}
              onContinue={() => canNext() && goTo(step + 1)}
            />
          )}

          {key === 'review' && (
            <div className="space-y-4">
              {(siteMode === 'theme' || siteMode === 'ai') && !siteBack && <ReviewSitePreview onEdit={() => goTo(stepIndex('site'))} onView={onStudioView} themeMode={siteMode === 'theme'} />}
              {unfinished.length > 0 && (
                <div role="alert" className={`${noteCls} org-peach`}>
                  <div className="font-semibold text-foreground">{t('onboard.wizard.review.unfinished')}</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {unfinished.map(s => (
                      <button key={s.key} type="button" onClick={() => goTo(s.id)} title={steps[s.id].label} className="inline-flex min-h-control max-w-full items-center rounded-full org-sand org-sand-hover px-3 py-1.5 text-xs font-semibold text-foreground md:min-h-0">
                        <span className="truncate">{steps[s.id].label}</span>
                      </button>
                    ))}
                  </div>
                  {unfinished.map(s => {
                    const issue = issueOf(s.key)
                    return issue ? (
                      <p key={s.key} className="mt-2 text-xs text-foreground-secondary">
                        {t('onboard.wizard.review.stepIssue', { step: steps[s.id].label, issue })}
                      </p>
                    ) : null
                  })}
                </div>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] lg:items-start gap-4 [&>*]:min-w-0">
              <Card title={t('onboard.wizard.review.application')}>
              <div className="space-y-2.5">
                {[
                  [
                    t('onboard.wizard.review.subscription'),
                    [selectedPlan?.name, interval === 'yearly' ? t('onboard.wizard.value.yearly') : t('onboard.wizard.value.monthly'), priceLabel, usd].filter(Boolean).join(' · '),
                  ],
                  ...(pickedIds.length
                    ? [
                        [
                          t('onboard.wizard.plan.addons'),
                          t('onboard.wizard.value.addons', { names: pickedIds.map(id => ADDON_INFO[id].name).join(', '), price: inr(addonsMonth) }),
                        ] as [string, string],
                      ]
                    : []),
                  [t('onboard.wizard.review.store'), `${displayName} (${effectiveSlug}.jeffistores.in)`],
                  ...(domainPick
                    ? [
                        [
                          t('onboard.wizard.review.domain'),
                          t('onboard.wizard.value.domain', { name: domainPick.name, price: formatPlatformMoney(domainPick.priceInr, { fractionDigits: 0 }) }),
                        ] as [string, string],
                      ]
                    : []),
                  [t('onboard.wizard.review.products'), productCats.map(c => categoryLabel(c, t)).join(', ') || '—'],
                  [t('onboard.wizard.review.contact'), [details.contact.phone, details.contact.email.trim()].filter(Boolean).join(' · ') || '—'],
                  [t('onboard.wizard.review.licences'), (!abroad && licences.map(l => DOCS[l.doc]?.name ?? l.doc).join(', ')) || t('onboard.wizard.value.noneNeeded')],
                  [t('onboard.wizard.review.business'), [kyb.bizName.trim(), entityLabel].filter(Boolean).join(' · ') || '—'],
                  [t('onboard.wizard.review.address'), bizAddress || '—'],
                  [t('onboard.wizard.review.signatory'), [kyb.signatoryName.trim(), kyb.signatoryDesignation.trim()].filter(Boolean).join(', ') || '—'],
                  ...(abroad
                    ? ([
                        [taxIdRequired(country) ? t('onboard.intl.business.vatNumber') : t('onboard.intl.review.taxId'), normalizeTaxId(country, kyb.intlKyb?.taxId ?? '') || '—'],
                        [
                          t('onboard.wizard.review.businessDocs'),
                          INTL_DOC_ORDER.filter(d => !!kyb.kybDocs[d]?.s3Key)
                            .map(d => docLabel(d, t))
                            .join(', ') || '—',
                        ],
                        [t('onboard.wizard.review.payments'), t('onboard.intl.review.manualPayments')],
                      ] as [string, string][])
                    : ([
                  [t('onboard.wizard.review.pan'), kyb.pan ? maskPan(kyb.pan) : '—'],
                  [
                    t('onboard.wizard.review.gst'),
                    kyb.gstRegistered
                      ? kyb.gstNumber || '—'
                      : kyb.gstRegistered === false
                        ? [t('onboard.wizard.value.notRegistered'), exemptLabel].filter(Boolean).join(' · ')
                        : '—',
                  ],
                  [
                    t('onboard.wizard.review.businessDocs'),
                    ['pan_card', kyb.gstRegistered ? 'gst_cert' : kyb.regDocType]
                      .filter(d => !!d && !!kyb.kybDocs[d]?.s3Key)
                      .map(d => docLabel(d, t))
                      .join(', ') || '—',
                  ],
                  [t('onboard.wizard.review.bank'), bankVerified ? `${bank.holderName} · ${maskAccount(bank.accountNumber)}` : t('onboard.wizard.value.notAdded')],
                  [t('onboard.wizard.review.upiId'), bankVerified && bank.upiId ? maskUpi(bank.upiId) : '—'],
                  [t('onboard.wizard.review.payouts'), dailyPayout ? t('onboard.wizard.value.dailyPayout') : t('onboard.wizard.value.weekly')],
                  [t('onboard.wizard.review.delhivery'), ownDelhivery ? t('onboard.wizard.value.ownAccount') : t('onboard.wizard.value.managed')],
                  [t('onboard.wizard.review.shiprocket'), ownShiprocket ? t('onboard.wizard.value.ownAccount') : t('onboard.wizard.value.managed')],
                  [t('onboard.wizard.review.payments'), ownRazorpay ? t('onboard.wizard.value.ownRazorpay') : t('onboard.wizard.value.routed')],
                      ] as [string, string][])),
                  [t('onboard.wizard.review.ownerName'), ownerFullName.trim() || '—'],
                  [t('onboard.wizard.review.mobile'), mobile || '—'],
                  [t('onboard.wizard.review.logo'), logoS3Key ? t('onboard.wizard.value.uploaded') : t('onboard.wizard.value.notUploaded')],
                  [t('onboard.wizard.review.seal'), sealS3Key ? t('onboard.wizard.value.uploaded') : t('onboard.wizard.value.notUploaded')],
                  [t('onboard.wizard.review.legal'), legalsAccepted ? t('onboard.wizard.value.accepted') : t('onboard.wizard.value.notAccepted')],
                  [t('onboard.wizard.review.site'), siteRow()],
                  ...(restoreBackup
                    ? [
                        [
                          t('onboard.wizard.review.restore'),
                          restoreBackup.archive
                            ? RESTORE_ITEMS.filter(i => restoreChoice?.[i])
                                .map(i => t(`onboard.wizard.restore.items.${i}.label`))
                                .join(', ') || t('onboard.wizard.value.restoreNo')
                            : restoreOptIn
                              ? t('onboard.wizard.value.restoreYes', { date: day(restoreBackup.capturedAt) })
                              : t('onboard.wizard.value.restoreNo'),
                        ] as [string, string],
                      ]
                    : []),
                ].map(([k, v]) => (
                  <Row key={k} label={k} value={v} />
                ))}
              </div>
              <PlanCouponLine coupon={coupon} className="mt-3 text-foreground-secondary" />
              {coupon?.addons.filter(c => pickedIds.includes(c.id)).map(c => (
                <p key={c.id} className="mt-1 text-sm text-foreground-secondary break-words">{ADDON_INFO[c.id].name}: <AddonCouponNote coupon={c} className="inline-flex" /></p>
              ))}
              </Card>

              {/* Subdomains preview */}
              <Card title={selectedPlan ? t('onboard.wizard.review.subdomainsOnPlan', { plan: selectedPlan.name }) : t('onboard.wizard.review.subdomainsTitle')}>
                <div className="space-y-1.5 text-xs font-mono">
                  {[
                    { id: 'storefront', url: `${effectiveSlug}.jeffistores.in`, ok: true },
                    { id: 'admin', url: `admin-${effectiveSlug}.jeffistores.in`, ok: true },
                    { id: 'invoices', url: `invoice-${effectiveSlug}.jeffistores.in`, ok: true },
                    {
                      id: 'purchaseOrders',
                      url: `purchaseorder-${effectiveSlug}.jeffistores.in`,
                      ok: ['growth', 'pro', 'enterprise'].includes(planSlug),
                    },
                    {
                      id: 'quotations',
                      url: `quotation-${effectiveSlug}.jeffistores.in`,
                      ok: ['growth', 'pro', 'enterprise'].includes(planSlug),
                    },
                    {
                      id: 'forms',
                      url: `forms-${effectiveSlug}.jeffistores.in`,
                      ok: ['growth', 'pro', 'enterprise'].includes(planSlug),
                    },
                    {
                      id: 'b2b',
                      url: `${effectiveSlug}.business.jeffistores.in`,
                      ok: ['pro', 'enterprise'].includes(planSlug),
                    },
                  ].map(s => (
                    <div
                      key={s.id}
                      className={`flex items-center gap-2 ${s.ok ? 'text-foreground' : 'text-foreground-muted opacity-60 line-through'}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${s.ok ? 'ecom-accent-bg' : 'bg-[var(--org-sand-deep)]'}`}
                      />
                      {/* i18n-keys: controller.ecom.onboard.wizard.subdomain.* */}
                      <span className="w-20 flex-shrink-0 break-words not-italic text-[11px] text-foreground-muted">{t(`onboard.wizard.subdomain.${s.id}`)}</span>
                      <span className="min-w-0 break-all"><Ltr>{s.url}</Ltr></span>
                    </div>
                  ))}
                </div>
              </Card>
              </div>
              {domainPick && (
                <Card title={t('onboard.wizard.review.domainTitle', { name: domainPick.name })}>
                  <p className="text-sm text-foreground-secondary mb-4">
                    {t('onboard.wizard.review.domainBody', {
                      price: formatPlatformMoney(domainPick.priceInr, { fractionDigits: 0 }),
                      renewal: formatPlatformMoney(domainPick.renewalPriceInr, { fractionDigits: 0 }),
                    })}
                  </p>
                  <ContactFields value={domainContact} onChange={setDomainContact} abroad={abroad} />
                  <p className="mt-2 text-xs text-foreground-muted">{t('onboard.wizard.review.registry')}</p>
                </Card>
              )}
              <div className={`${noteCls} org-peach`}>
                {/* Assumes payment: the administrator picks Mandatory or Optional at approval. */}
                {abroad ? t('onboard.intl.review.afterSubmit', { time: t('shared.reviewTime') }) : t('onboard.wizard.review.afterSubmit', { time: t('shared.reviewTime') })}
                {designPaid && <p className="mt-2 font-semibold text-foreground">{t('onboard.wizard.review.designPaidNote')}</p>}
              </div>
            </div>
          )}

        </StepSlide>

          {/* ── Navigation ── */}
          {stepIssue && (
            <div className="mt-6 flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
              <p className="min-w-0 text-end text-xs text-foreground-muted" aria-live="polite">
                {t('onboard.wizard.nav.toContinue', { issue: stepIssue })}
              </p>
              {standardWay && (
                <button type="button" onClick={() => void (themeWay ? chooseSite('theme') : chooseSite('self', step + 1))} className="ecom-focus inline-flex min-h-control items-center text-xs font-semibold text-foreground-secondary underline underline-offset-2 hover:text-foreground md:min-h-0">
                  {themeWay ? t('studio.pay.backToTheme') : t('onboard.wizard.nav.takeStandard')}
                </button>
              )}
            </div>
          )}
          <div className={`${stepIssue ? 'mt-2' : 'mt-6'} flex items-stretch justify-between gap-3`}>
            <button
              type="button"
              onClick={() => goTo(step - 1)}
              disabled={step === 0}
              className={ghostBtn}
            >
              {t('onboard.wizard.nav.back')}
            </button>
            {isLast ? (
              <button onClick={submit} disabled={busy || unfinished.length > 0 || siteGapNow === 'wait'} className={`${primaryBtn} flex-1 sm:flex-none px-6`}>
                {busy ? t('onboard.wizard.nav.submitting') : t('onboard.wizard.nav.submit')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => canNext() && goTo(step + 1)}
                disabled={!canNext()}
                // While the design is to be paid for (or chosen), paying is the step's one main button.
                className={`${standardWay ? ghostBtn : primaryBtn} flex-1 sm:flex-none px-6`}
              >
                {t('onboard.wizard.nav.continue')}
              </button>
            )}
          </div>
      </div>
    </OnboardShell>
  )
}
