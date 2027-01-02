'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { BarChart3, Check, Copy, ExternalLink, Globe, Inbox, Loader2, Pause, Pencil, Store } from 'lucide-react'
import { LOCALE_INFO, intlTag, offeredLocales } from '@jeffi/i18n'
import { ActionCorner } from '@/components/admin/kit/core'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { StorePlanOffer } from '@controller/lib/showcase/state'
import { hostingView } from '@controller/lib/showcase/hosting'
import KeepOnline from '@controller/components/ecom/KeepOnline'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'
import type { RevisionView } from '@controller/lib/showcase-builder/revisions'
import PageHeader from '../../_components/PageHeader'
import { Card, Row } from '../../_components/Card'
import HostText from '../../_components/HostText'
import { Reveal } from '../../../_ui/motion'
import { LineCouponNote } from '../../../_ui/CouponBill'
import { priceOf, withPrice, type Priced } from '../../../_ui/shown-price'
import { billMonth, hostingText, showcaseDay, type PricedSite } from '../hosting-text'
import { nextStep } from '../next-step'
import Truncate from '../Truncate'
import MultilingualCard from './MultilingualCard'
import RevisionCard from './RevisionCard'
import SiteHero from './SiteHero'
import type { HostingAct } from './NextStep'
import UpgradeOffer, { UPGRADE_HREF, useUpgradeHidden } from './UpgradeOffer'

type Action = HostingAct | 'pause' | 'renew_off'

const DAY = 86_400_000
/** The store offer waits until the site has been live this long, unless enquiries come in first. */
const UPGRADE_AFTER_DAYS = 14
const btn = 'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border px-5 py-2 max-md:py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-control'
const secondary = `${btn} border-border-default text-foreground hover:bg-surface-secondary`
const rowText = 'min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary'

function CopyButton({ text }: { text: string }) {
  const t = useTranslations('controller.ecom')
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <button type="button" onClick={copy} className={secondary} aria-label={t('showcase.site.copyAria')}>
      {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />} <Truncate>{copied ? t('showcase.site.copied') : t('showcase.site.copy')}</Truncate>
    </button>
  )
}

/** The languages visitors can pick on a site with the add-on, each in its own script. */
function offeredNames(locale: string): string {
  const names = offeredLocales()
    .filter(l => l !== 'en')
    .map(l => LOCALE_INFO[l].label)
  try {
    return new Intl.ListFormat(intlTag(locale), { type: 'conjunction' }).format(names)
  } catch {
    return names.join(', ')
  }
}

/** One Showcase site's page: the site as it looks and the one thing to do now, then sharing, changing it, languages,
 *  its enquiries and its payment, and a store once that makes sense. */
export default function ShowcaseClient({
  initial,
  tenantSlug,
  plans,
  multilingual = null,
  revision = null,
  hasStore = true,
  enquiries = 0,
}: {
  /** With the site's price, which the page read once for the store; so has `multilingual`. */
  initial: PricedSite
  tenantSlug: string
  hasStore?: boolean
  plans: StorePlanOffer[] | null
  multilingual?: (MultilingualState & Priced) | null
  revision?: RevisionView | null
  /** All enquiries the site has had, read or not. */
  enquiries?: number
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [s, setS] = useState(initial)
  const [busy, setBusy] = useState<Action | null>(null)
  const [upgradeHidden, hideUpgrade] = useUpgradeHidden(initial.id)
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => setNow(Date.now()), [])
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  const base = `/dashboard/showcase/${s.id}`
  const analyticsHref = `${base}/analytics${query}`
  const draft = s.status === 'draft'
  // A draft is still in the builder; a published site is edited from the console.
  const editHref = draft ? `/onboard/showcase?site=${s.id}` : `${base}/edit${query}`

  // An answer without the price itself keeps the page's.
  const changed = (next: PricedSite) => setS(was => withPrice(next, was.price))

  async function act(action: Action, done?: string, languages = false) {
    setBusy(action)
    let leaving = false
    try {
      const res = await fetch(`/api/ecom/showcase/${s.id}/hosting${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(languages ? { action, languages } : { action }),
      })
      const data = await res.json().catch(() => ({}))
      // 402 with a checkoutUrl: the owner pays on Razorpay.
      if (!res.ok && data.checkoutUrl) {
        leaving = true
        showToast(t('showcase.site.openingRazorpay'), 'info')
        window.location.href = data.checkoutUrl
        return
      }
      if (!res.ok) {
        showToast(data.error || t('showcase.site.error'), 'error')
        return
      }
      changed(data)
      if (done) showToast(done, 'success')
    } catch {
      showToast(t('domains.networkError'), 'error')
    } finally {
      if (!leaving) setBusy(null)
    }
  }

  // i18n-keys: controller.ecom.showcase.site.nowLive, controller.ecom.showcase.site.autopaySet, controller.ecom.showcase.site.liveAgain
  const DONE: Record<HostingAct, string> = { publish: 'showcase.site.nowLive', autopay: 'showcase.site.autopaySet', renew_on: 'showcase.site.autopaySet', resume: 'showcase.site.liveAgain' }
  const onAct = (a: HostingAct, languages?: boolean) => act(a, t(DONE[a]), languages)

  const [ml, setMl] = useState(multilingual)
  const languagesOn = !!ml && ['active', 'trial', 'awaiting_payment'].includes(ml.lineStatus ?? '')
  // Taking the languages out can drop an open checkout: the step and its price follow.
  async function languagesChanged(next: MultilingualState & Priced) {
    setMl(next)
    const res = await fetch(`/api/ecom/showcase/${s.id}/hosting${query}`).catch(() => null)
    if (res?.ok) changed(await res.json())
  }

  async function autopayOff() {
    const last = s.free ? s.trialEndsAt : s.paidUntil
    const off = last ? t('showcase.site.offConfirmUntil', { host: s.host, date: showcaseDay(last, locale) }) : t('showcase.site.offConfirm', { host: s.host })
    const ok = await confirm({
      title: t('showcase.site.offConfirmTitle'),
      // The languages leave the bill with the site.
      message: languagesOn ? `${off} ${t('showcase.site.offConfirmLanguages')}` : off,
      confirmLabel: t('showcase.actions.turnOffAutopay'),
      variant: 'danger',
    })
    if (ok) act('renew_off', t('showcase.site.autopayOffDone'))
  }

  const kind = nextStep(s)
  const hosting = hostingView(s)
  const hostingLabel = hostingText(t, locale, s, hosting.kind).label
  const autopayLabel = s.autopay
    ? t('showcase.site.autopayOn')
    : s.checkoutUrl
      ? t('showcase.site.autopayWaiting')
      : s.lineStatus === 'ending'
        ? t('showcase.site.autopayOff')
        : t('showcase.site.autopayNotSetUp')
  const status = draft
    ? t('showcase.status.draft')
    : s.status === 'paused'
      ? s.pauseReason === 'unpaid'
        ? t('showcase.status.offlineUnpaid')
        : t('showcase.status.pausedByYou')
      : `${t('shared.serviceStatus.live')} · ${hostingLabel}`
  const names = offeredNames(locale)
  const month = billMonth(s)
  const paying = kind === 'pay' || kind === 'finishPay' || kind === 'renew'
  const daysLive = now && s.publishedAt ? (now - Date.parse(s.publishedAt)) / DAY : 0
  const storeOffer = !hasStore && !!plans?.length && kind !== 'keep'
  const showUpgrade = storeOffer && upgradeHidden === false && s.status === 'live' && (enquiries > 0 || s.unreadLeads > 0 || daysLive >= UPGRADE_AFTER_DAYS)
  const revisionFirst = revision?.status === 'ready'

  const statusLine = (
    <>
      {s.status === 'live' && <span aria-hidden className="ecom-live-dot shrink-0" />}
      <span className={`min-w-0 break-words ${hosting.tone === 'warn' ? 'org-burgundy-text' : ''}`}>{status}</span>
    </>
  )

  return (
    <>
      <PageHeader
        title={s.name}
        crumbs={[{ label: t('shared.serviceName.showcase'), href: `/dashboard/showcase${query}` }]}
        status={statusLine}
        folded
        actions={
          <ActionCorner className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 max-md:flex-nowrap max-md:gap-1.5">
            <Link href={editHref} className={secondary}>
              <Pencil className="h-4 w-4 shrink-0" /> <Truncate>{draft ? t('showcase.actions.continueSetup') : t('showcase.actions.editSite')}</Truncate>
            </Link>
            {!draft && (
              <Link href={analyticsHref} className={secondary}>
                <BarChart3 className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.analytics')}</Truncate>
              </Link>
            )}
            <Link href={`${base}/domain${query}`} className={secondary}>
              <Globe className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.domain')}</Truncate>
            </Link>
            {s.status === 'live' && (
              <button type="button" onClick={() => act('pause', t('showcase.site.nowPaused'))} disabled={!!busy} className={secondary}>
                {busy === 'pause' ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Pause className="h-4 w-4 shrink-0" />} <Truncate>{t('showcase.site.pause')}</Truncate>
              </button>
            )}
            {storeOffer && !showUpgrade && (
              <Link href={UPGRADE_HREF} className={secondary}>
                <Store className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.upgrade.action')}</Truncate>
              </Link>
            )}
          </ActionCorner>
        }
      />

      <div className="space-y-6 max-md:space-y-4">
        {kind === 'keep' && <KeepOnline site={s} plans={plans} tenantSlug={tenantSlug} busy={busy === 'resume' || busy === 'autopay'} onKeep={() => act(s.status === 'paused' ? 'resume' : 'autopay', t('showcase.site.onSubscription'))} />}

        <SiteHero
          s={s}
          kind={kind}
          busy={!!busy}
          onAct={onAct}
          editHref={editHref}
          subscribeHref={`/dashboard/billing/subscribe${query}`}
          languages={ml && !languagesOn ? { price: priceOf(ml), names } : null}
        />

        {revision && revisionFirst && (
          <Reveal>
            <RevisionCard siteId={s.id} tenantSlug={tenantSlug} initial={revision} />
          </Reveal>
        )}

        {/* A draft has nothing on the left yet: its one card takes the whole width. */}
        <div className={`grid grid-cols-1 items-start gap-6 max-md:gap-4 ${draft && !(revision && !revisionFirst) ? '' : 'lg:grid-cols-2'}`}>
          <div className="min-w-0 space-y-6 empty:hidden max-md:space-y-4">
            {s.status === 'live' && (
              <Reveal>
                <Card title={t('showcase.next.shareCard')}>
                  <div className="flex flex-wrap items-center gap-3">
                    <HostText host={s.host} className="min-w-0 font-mono text-sm text-foreground" />
                    <div className="ms-auto flex min-w-0 max-w-full flex-wrap gap-2">
                      <CopyButton text={`https://${s.host}`} />
                      <a href={s.previewUrl} target="_blank" rel="noopener noreferrer" className={secondary}>
                        <Truncate>{t('showcase.actions.open')}</Truncate> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-foreground-secondary">
                    {s.publishedAt ? t('showcase.site.onlineSince', { date: showcaseDay(s.publishedAt, locale) }) : t('showcase.site.online')}{' '}
                    <Link href={`${base}/domain${query}`} className="font-semibold text-foreground underline-offset-4 hover:underline max-md:relative max-md:hit-44">
                      {t('showcase.next.ownDomain')}
                    </Link>
                  </p>
                </Card>
              </Reveal>
            )}

            {!draft && (
              <Reveal delay={0.05}>
                <Card title={t('showcase.next.changeCard')}>
                  <div className="flex flex-wrap items-center gap-4">
                    <p className={rowText}>{t('showcase.next.changeBody')}</p>
                    <Link href={editHref} className={secondary}>
                      <Pencil className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.editSite')}</Truncate>
                    </Link>
                  </div>
                </Card>
              </Reveal>
            )}

            {revision && !revisionFirst && (
              <Reveal delay={0.05}>
                <RevisionCard siteId={s.id} tenantSlug={tenantSlug} initial={revision} />
              </Reveal>
            )}

            {/* The custom design (showcase-custom) goes here once merged: <CustomDesignOffer siteId={s.id} tenantSlug={tenantSlug} /> */}

            {ml && !draft && (
              <Reveal delay={0.07}>
                <MultilingualCard
                  siteId={s.id}
                  tenantSlug={tenantSlug}
                  initial={ml}
                  onChange={languagesChanged}
                  languages={names}
                  startsOn={s.free ? s.trialEndsAt : null}
                  lead={paying && kind !== 'renew' ? { label: t('showcase.next.pay.action'), href: '#next-step' } : null}
                />
              </Reveal>
            )}
          </div>

          <div className="min-w-0 space-y-6 max-md:space-y-4">
            <Reveal delay={0.07}>
              <Card title={t('showcase.next.fromSite')}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-rose org-burgundy-text max-md:hidden">
                      <Inbox className="h-5 w-5" />
                    </span>
                    <p className={rowText}>{s.unreadLeads > 0 ? t('showcase.site.newEnquiries', { count: s.unreadLeads }) : t('showcase.site.enquiriesArrive')}</p>
                    <Link href={`${base}/leads${query}`} className={secondary}>
                      <Truncate>{t('showcase.site.openEnquiries')}</Truncate>
                    </Link>
                  </div>
                  {!draft && (
                    <div className="flex flex-wrap items-center gap-4 border-t border-border-default pt-4">
                      <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-gold-soft org-gold-text max-md:hidden">
                        <BarChart3 className="h-5 w-5" />
                      </span>
                      <p className={rowText}>{t('showcase.site.visitorsBody')}</p>
                      <Link href={analyticsHref} className={secondary}>
                        <Truncate>{t('showcase.site.openAnalytics')}</Truncate>
                      </Link>
                    </div>
                  )}
                </div>
              </Card>
            </Reveal>

            {!draft && (
              <Reveal delay={0.1}>
                <Card title={t('showcase.next.paymentCard')}>
                  <div className="space-y-2.5">
                    <Row label={t('showcase.site.status')} value={<span className={hosting.tone === 'warn' ? 'org-burgundy-text' : ''}>{hostingLabel}</span>} />
                    <Row label={t('showcase.site.price')} value={t('showcase.site.priceText', { price: priceOf(s).text })} />
                    {hosting.kind !== 'unbilled' && <Row label={t('showcase.site.autopay')} value={autopayLabel} />}
                  </div>
                  <LineCouponNote coupon={s.coupon} className="mt-3 text-sm text-foreground-secondary" />
                  {(hosting.kind === 'trial_autopay' || hosting.kind === 'active') && (
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border-default pt-5">
                      {month && (
                        <p className={rowText}>
                          {hosting.kind === 'trial_autopay' && s.trialEndsAt ? t('showcase.site.firstCharge', { price: month, date: showcaseDay(s.trialEndsAt, locale) }) : t('showcase.site.monthlyCharge', { price: month })}
                        </p>
                      )}
                      <button type="button" onClick={autopayOff} disabled={!!busy} className={secondary}>
                        {busy === 'renew_off' && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />} <Truncate>{t('showcase.actions.turnOffAutopay')}</Truncate>
                      </button>
                    </div>
                  )}
                </Card>
              </Reveal>
            )}

            {showUpgrade && (
              <Reveal delay={0.12}>
                <UpgradeOffer plans={plans!} onHide={hideUpgrade} />
              </Reveal>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
