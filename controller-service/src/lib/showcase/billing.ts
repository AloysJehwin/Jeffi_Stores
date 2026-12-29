import 'server-only'
import { fromMinor, minorUnits } from '@jeffi/pricing'
import { controlPlanePool, getOwnerById } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { sendShowcaseEmail } from '@/lib/shared/ecom-emails'
import { mailFor } from '@/lib/email/recipient'
import { getShowcaseById, resumeShowcase, tenantIsUnbilled, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { businessWorkspace, ensureShowcaseWorkspace } from '@/lib/showcase/workspace'
import { showcaseHost } from '@/lib/showcase/host'
import { getOpenLine, type BillingLine } from '@controller/lib/billing/lines'
import { applyChange, type ChangeResult, type LineInput } from '@controller/lib/billing/subscription'
import { showcasePrices } from '@controller/lib/region/showcase-prices'
import { inrField, listedPrice, priceWords, type PriceView } from './price-view'

// Showcase hosting: free for SHOWCASE_TRIAL_DAYS from the first publish, then a showcase_site line (₹200/month in India,
// abroad the country's own price) on the workspace's subscription. The billing handler (lib/billing/webhook.ts) extends
// paid_until on each charge and brings a site paused for non-payment back; the billing sweep pauses a site whose trial
// ended unpaid (no grace, decision 2) or whose halted subscription's grace ran out.

export const SHOWCASE_REMIND_DAYS = 2
const DAY_MS = 86_400_000

const CONSOLE = `https://ecom.${ROOT_DOMAIN}/dashboard`
const day = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** The workspace that pays for a site: its own, else the owner's workspace of the same business, never another
 *  business's; null when it has none yet (ensureShowcaseWorkspace makes it when needed). */
export async function showcaseWalletTenant(site: Pick<ShowcaseSiteRow, 'tenantId' | 'ownerId' | 'business'>): Promise<string | null> {
  if (site.tenantId) return site.tenantId
  return businessWorkspace(site.ownerId, site.business?.name).catch(() => null)
}

export interface ShowcaseBilling {
  /** A month's hosting in rupees: India's price where the workspace pays in another currency. What is shown is `price`. */
  priceInr: number
  price?: PriceView
  /** Still in the free trial that started with the first publish. */
  free: boolean
  /** Paid time has ended. */
  lapsed: boolean
  /** Keeping it online needs the owner: the trial ends within SHOWCASE_REMIND_DAYS, or it has lapsed, unpaid. */
  due: boolean
  /** A live site goes offline on this day unless it is paid. */
  pausesOn: string | null
  trialEndsAt: string | null
  /** Its billing line: trial, awaiting_payment, active, ending, legacy_wallet; null when none. */
  lineStatus: BillingLine['status'] | null
  /** On a subscription that will charge for it (autopay set up). */
  onSubscription: boolean
}

export function showcaseBilling(site: ShowcaseSiteRow, line: BillingLine | null = null, now = Date.now(), price: PriceView = listedPrice('showcase_site')): ShowcaseBilling & { price: PriceView } {
  const paid = site.paidUntil ? Date.parse(site.paidUntil) : null
  const trialEnd = site.trialEndsAt ? Date.parse(site.trialEndsAt) : null
  const lapsed = paid !== null && paid <= now
  const covered = !!line && (line.status === 'active' || ((line.status === 'trial' || line.status === 'awaiting_payment') && !!line.subscriptionId))
  const free = trialEnd !== null && trialEnd > now && (line?.status ?? 'trial') === 'trial'
  const pausesOn =
    site.status !== 'live' || covered
      ? null
      : line?.status === 'legacy_wallet' || line?.graceUntil
        ? (line.graceUntil ?? null)
        : free
          ? new Date(trialEnd!).toISOString()
          : null
  return {
    priceInr: inrField('showcase_site', price),
    price,
    free,
    lapsed,
    due: site.status !== 'draft' && !covered && (lapsed || (paid !== null && paid - now <= SHOWCASE_REMIND_DAYS * DAY_MS) || line?.status === 'legacy_wallet'),
    pausesOn,
    trialEndsAt: site.trialEndsAt,
    lineStatus: line?.status ?? null,
    onSubscription: covered,
  }
}

export async function showcaseLine(site: Pick<ShowcaseSiteRow, 'id' | 'tenantId'>): Promise<BillingLine | null> {
  return site.tenantId ? getOpenLine(site.tenantId, 'showcase_site', site.id).catch(() => null) : null
}

export type ShowcaseCharge =
  | { ok: true; charged: boolean; resumed: boolean; site: ShowcaseSiteRow }
  /** `checkout`: the owner approves the subscription at checkoutUrl; `no_wallet`: no workspace to bill. */
  | { ok: false; code: 'not_found' | 'draft' | 'not_due' | 'no_page' | 'no_wallet' | 'wallet' | 'checkout'; error: string; site: ShowcaseSiteRow | null; checkoutUrl?: string }

const FREE_MONTH_SQL = `UPDATE showcase_sites
    SET paid_until = GREATEST(COALESCE(paid_until, now()), now()) + interval '1 month',
        status = CASE WHEN status = 'paused' AND pause_reason = 'unpaid' THEN 'live' ELSE status END,
        pause_reason = CASE WHEN status = 'paused' AND pause_reason = 'unpaid' THEN NULL ELSE pause_reason END,
        updated_at = now()
  WHERE id = $1`

/** The hosting's month, with the languages when they join it: "₹299/month "; empty when the prices can't be read. */
async function monthText(tenantId: string, languages: boolean): Promise<string> {
  const p = await showcasePrices({ tenantId }).catch(() => null)
  if (!p) return ''
  const site = p.showcase_site.money
  const minor = minorUnits(site) + (languages ? minorUnits(p.showcase_multilingual.money) : 0)
  return `${priceWords(fromMinor(minor, site.currency))}/month `
}

async function payer(site: ShowcaseSiteRow) {
  const owner = await getOwnerById(site.ownerId)
  return { email: owner?.email ?? '', name: owner?.name ?? null }
}

/** Put the site on the workspace's subscription (from its trial end while it lasts). `languages`: the Multilingual
 *  add-on joins the same change (one approval) and starts with the site's first charge. */
export async function addShowcaseToSubscription(siteId: string, opts: { languages?: boolean } = {}): Promise<ShowcaseCharge> {
  const site = await getShowcaseById(siteId)
  if (!site) return { ok: false, code: 'not_found', error: 'Site not found.', site: null }
  if (site.status === 'draft' || !site.publishedAt) return { ok: false, code: 'draft', error: 'Publish the site first: its trial is free.', site }
  if (site.workspaceSuspended) return { ok: false, code: 'no_wallet', error: 'This workspace is suspended. Please contact support.', site }
  const tenantId = site.tenantId ?? (await ensureShowcaseWorkspace(site).catch(() => null))
  if (!tenantId) return { ok: false, code: 'no_wallet', error: 'This site has no workspace to bill.', site }
  if (await tenantIsUnbilled(tenantId)) {
    // No payment required and no subscription (Jeffi Stores, an Optional store): hosting is a free month at a time.
    await controlPlanePool().query(FREE_MONTH_SQL, [site.id])
    return { ok: true, charged: false, resumed: false, site: (await getShowcaseById(site.id)) ?? site }
  }
  const trial = site.trialEndsAt && Date.parse(site.trialEndsAt) > Date.now() ? site.trialEndsAt : null
  const lines: LineInput[] = [{ kind: 'showcase_site', ref: site.id, trialEndsAt: trial }]
  if (opts.languages) lines.push({ kind: 'showcase_multilingual', ref: site.id, trialEndsAt: trial })
  const r: ChangeResult = await applyChange(tenantId, { add: lines }, await payer(site))
  const after = (await getShowcaseById(site.id)) ?? site
  if (r.status === 'checkout' || r.status === 'scheduled') {
    const month = await monthText(tenantId, !!opts.languages)
    return { ok: false, code: 'checkout', error: `Pay ${month}on your subscription to keep ${showcaseHost(site.slug)} live.`, site: after, checkoutUrl: r.checkoutUrl ?? undefined }
  }
  return { ok: true, charged: false, resumed: false, site: after }
}

/** Pay now from the console: only while it is due (so a second click can't add it twice). */
export async function payShowcaseNow(siteId: string): Promise<ShowcaseCharge> {
  const site = await getShowcaseById(siteId)
  if (!site) return { ok: false, code: 'not_found', error: 'Site not found.', site: null }
  if (!showcaseBilling(site, await showcaseLine(site)).due) return { ok: false, code: 'not_due', error: `Nothing to pay yet: hosting is paid until ${day(site.paidUntil!)}.`, site }
  return addShowcaseToSubscription(siteId)
}

/** Back online from the console: free while hosting is paid, else it goes on the subscription first. */
export async function goLiveShowcase(siteId: string, opts: { languages?: boolean } = {}): Promise<ShowcaseCharge> {
  const first = await resumeShowcase(siteId)
  if (first.ok) return { ok: true, charged: false, resumed: true, site: first.site }
  if (first.code !== 'payment_due') return { ok: false, code: first.code, error: first.error, site: first.site ?? null }
  const added = await addShowcaseToSubscription(siteId, opts)
  if (!added.ok) return added
  const live = await resumeShowcase(siteId)
  if (live.ok) return { ok: true, charged: false, resumed: true, site: live.site }
  return { ok: false, code: live.code === 'payment_due' ? 'checkout' : live.code, error: live.error, site: live.site ?? added.site }
}

/** "Your site is back online" after a charge brought a paused site back (lib/billing/webhook.ts). */
export async function notifyShowcaseResumed(siteId: string): Promise<void> {
  const site = await getShowcaseById(siteId)
  const owner = site && (await getOwnerById(site.ownerId))
  if (!site || !owner?.email) return
  const slug = site.tenantId
    ? ((await controlPlanePool().query(`SELECT slug FROM tenants WHERE id = $1`, [site.tenantId]).catch(() => null))?.rows[0]?.slug as string | undefined)
    : undefined
  const m = await mailFor('email.showcase.resumed', { kind: 'owner', email: owner.email })
  const host = showcaseHost(site.slug)
  const paidUntil = (d: Date | string) => m.f.date(d, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  await sendShowcaseEmail(
    { email: owner.email, name: owner.name },
    {
      locale: m.locale,
      subject: m.t('subject', { host }),
      title: m.t('title'),
      lines: [m.t.markup('line', { host, strong: chunks => `<strong>${chunks}</strong>` })],
      rows: site.paidUntil ? [{ label: m.t('paidUntil'), value: paidUntil(site.paidUntil) }] : [],
      cta: { href: `${CONSOLE}/showcase${slug ? `?tenant=${encodeURIComponent(slug)}` : ''}`, label: m.t('cta') },
    }
  )
}
