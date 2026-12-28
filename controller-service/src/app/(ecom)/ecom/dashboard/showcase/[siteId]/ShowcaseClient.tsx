'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowLeft, BarChart3, Check, Copy, ExternalLink, Globe, Inbox, Loader2, Pencil, Store } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { ShowcaseConsoleState, StorePlanOffer } from '@controller/lib/showcase/state'
import { hostingView, needsKeepOnline } from '@controller/lib/showcase/hosting'
import KeepOnline from '@controller/components/ecom/KeepOnline'
import PageHeader from '../../_components/PageHeader'
import { Card, Row } from '../../_components/Card'
import HostText from '../../_components/HostText'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { hostingText, showcaseDay, showcasePrice } from '../hosting-text'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import StatusChip from '../StatusChip'
import Truncate from '../Truncate'
import { Reveal } from '../../../_ui/motion'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'
import MultilingualCard from './MultilingualCard'
import RevisionCard from './RevisionCard'
import type { RevisionView } from '@controller/lib/showcase-builder/revisions'
import SiteHero from './SiteHero'
import { LineCouponNote } from '../../../_ui/CouponBill'

type Action = 'publish' | 'pause' | 'resume' | 'autopay' | 'renew_off'

const btn = 'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border px-5 py-2 max-md:py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-control'
const primary = `${btn} border-transparent ecom-accent-bg ecom-sheen text-white`
const secondary = `${btn} border-border-default text-foreground hover:bg-surface-secondary`

function StatusPill({ s }: { s: ShowcaseConsoleState }) {
  const t = useTranslations('controller.ecom')
  const label =
    s.status === 'live'
      ? t('shared.serviceStatus.live')
      : s.status === 'paused'
        ? s.pauseReason === 'unpaid'
          ? t('showcase.status.offlineUnpaid')
          : t('showcase.status.paused')
        : t('showcase.status.draft')
  return <StatusChip status={s.status}>{label}</StatusChip>
}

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
    <button
      type="button"
      onClick={copy}
      className={secondary}
      aria-label={t('showcase.site.copyAria')}
    >
      {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />} <Truncate>{copied ? t('showcase.site.copied') : t('showcase.site.copy')}</Truncate>
    </button>
  )
}

const sep = 'mt-5 flex flex-wrap items-center gap-3 border-t border-border-default pt-5'

/** What the owner can do about hosting now: set up, approve, stop or restart autopay. KeepOnline covers lapsed and halted. */
function HostingAction({
  s,
  kind,
  busy,
  spin,
  query,
  onAutopay,
  onAutopayOff,
}: {
  s: ShowcaseConsoleState
  kind: ReturnType<typeof hostingView>['kind']
  busy: Action | null
  spin: (a: Action) => ReactNode
  query: string
  onAutopay: () => void
  onAutopayOff: () => void
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const day = (iso: string) => showcaseDay(iso, locale)
  const text = 'min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary'
  const price = showcasePrice(s.priceInr)
  if (kind === 'trial')
    return (
      <div className={sep}>
        <p className={text}>
          {s.trialEndsAt ? t('showcase.site.trialUntil', { date: day(s.trialEndsAt), price }) : t('showcase.site.trialUntilEnd', { price })}
        </p>
        <button type="button" onClick={onAutopay} disabled={!!busy} className={primary}>
          {spin('autopay')} <Truncate>{t('showcase.actions.setUpAutopay')}</Truncate>
        </button>
      </div>
    )
  if (kind === 'approve')
    return (
      <div className={sep}>
        <p className={text}>{t('showcase.site.approvePrompt')}</p>
        <a href={s.checkoutUrl!} className={primary}>
          <Truncate>{t('showcase.actions.approveAutopay')}</Truncate>
        </a>
      </div>
    )
  if (kind === 'trial_autopay' || kind === 'active')
    return (
      <div className={sep}>
        <p className={text}>
          {kind === 'trial_autopay' && s.trialEndsAt ? t('showcase.site.firstCharge', { price, date: day(s.trialEndsAt) }) : t('showcase.site.monthlyCharge', { price })}
        </p>
        <button type="button" onClick={onAutopayOff} disabled={!!busy} className={secondary}>
          {spin('renew_off')} <Truncate>{t('showcase.actions.turnOffAutopay')}</Truncate>
        </button>
      </div>
    )
  if (kind === 'ending')
    return (
      <div className={sep}>
        <p className={text}>{s.endsAt ? t('showcase.site.endingOn', { date: day(s.endsAt) }) : t('showcase.site.endingAtMonthEnd')}</p>
        <button type="button" onClick={onAutopay} disabled={!!busy} className={primary}>
          {spin('autopay')} <Truncate>{t('showcase.site.turnAutopayOn')}</Truncate>
        </button>
      </div>
    )
  if (kind === 'legacy')
    return (
      <div className={sep}>
        <p className={text}>
          {s.graceUntil ? t('showcase.site.legacyBy', { date: day(s.graceUntil) }) : t('showcase.site.legacy')}
        </p>
        <Link href={`/dashboard/billing/subscribe${query}`} className={primary}>
          <Truncate>{t('showcase.actions.moveToSubscription')}</Truncate>
        </Link>
      </div>
    )
  return null
}

/** One Showcase site's console page: its address, whether it is online, and its hosting. */
export default function ShowcaseClient({ initial, tenantSlug, plans, multilingual = null, revision = null, hasStore = true }: { initial: ShowcaseConsoleState; tenantSlug: string; hasStore?: boolean; plans: StorePlanOffer[] | null; multilingual?: MultilingualState | null; revision?: RevisionView | null }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [s, setS] = useState(initial)
  const [busy, setBusy] = useState<Action | null>(null)
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  const base = `/dashboard/showcase/${s.id}`
  const analyticsHref = `${base}/analytics${query}`
  // A draft is still in the builder; a published site is edited from the console.
  const editHref = s.status === 'draft' ? `/onboard/showcase?site=${s.id}` : `${base}/edit${query}`

  async function act(action: Action, done?: string) {
    setBusy(action)
    let leaving = false
    try {
      const res = await fetch(`/api/ecom/showcase/${s.id}/hosting${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json().catch(() => ({}))
      // 402 with a checkoutUrl: the owner approves autopay on Razorpay.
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
      setS(data)
      if (done) showToast(done, 'success')
    } catch {
      showToast(t('domains.networkError'), 'error')
    } finally {
      if (!leaving) setBusy(null)
    }
  }

  async function autopayOff() {
    const last = s.free ? s.trialEndsAt : s.paidUntil
    const ok = await confirm({
      title: t('showcase.site.offConfirmTitle'),
      message: last ? t('showcase.site.offConfirmUntil', { host: s.host, date: showcaseDay(last, locale) }) : t('showcase.site.offConfirm', { host: s.host }),
      confirmLabel: t('showcase.actions.turnOffAutopay'),
      variant: 'danger',
    })
    if (ok) act('renew_off', t('showcase.site.autopayOffDone'))
  }

  const spin = (a: Action) => (busy === a ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null)
  const unpaidOffline = s.status === 'paused' && s.pauseReason === 'unpaid'
  const hosting = hostingView(s)
  const hostingLabel = hostingText(t, locale, s, hosting.kind).label
  const keep = needsKeepOnline(s)
  const autopayLabel = s.autopay
    ? t('showcase.site.autopayOn')
    : s.checkoutUrl
      ? t('showcase.site.autopayWaiting')
      : s.lineStatus === 'ending'
        ? t('showcase.site.autopayOff')
        : t('showcase.site.autopayNotSetUp')

  return (
    <>
      <PageHeader
        eyebrow={t('shared.serviceName.showcase')}
        title={s.name}
        actions={
          <>
            <Link href={`/dashboard/showcase${query}`} className={secondary}>
              <ArrowLeft className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.allSites')}</Truncate>
            </Link>
            <StatusPill s={s} />
            <Link href={editHref} className={secondary}>
              <Pencil className="h-4 w-4 shrink-0" /> <Truncate>{s.status === 'draft' ? t('showcase.actions.continueSetup') : t('showcase.actions.editSite')}</Truncate>
            </Link>
            {s.status !== 'draft' && (
              <Link href={analyticsHref} className={secondary}>
                <BarChart3 className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.analytics')}</Truncate>
              </Link>
            )}
            {s.status === 'live' && (
              <a href={s.previewUrl} target="_blank" rel="noopener noreferrer" className={primary}>
                <Truncate>{t('showcase.actions.openSite')}</Truncate> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            )}
          </>
        }
      />

      <div className="space-y-6 max-md:space-y-4">
        {keep && <KeepOnline site={s} plans={plans} tenantSlug={tenantSlug} busy={busy === 'resume' || busy === 'autopay'} onKeep={() => act(s.status === 'paused' ? 'resume' : 'autopay', t('showcase.site.onSubscription'))} />}

        {revision && (
          <Reveal>
            <RevisionCard siteId={s.id} tenantSlug={tenantSlug} initial={revision} />
          </Reveal>
        )}

        <SiteHero s={s} />

        <Reveal delay={0.07}>
          <Card title={t('showcase.yourSite')}>
            <div className="flex flex-wrap items-center gap-3">
              <HostText host={s.host} className="min-w-0 font-mono text-sm text-foreground" />
              <div className="ms-auto flex min-w-0 max-w-full flex-wrap gap-2">
                <CopyButton text={`https://${s.host}`} />
                <a href={s.previewUrl} target="_blank" rel="noopener noreferrer" className={secondary}>
                  <Truncate>{t('showcase.actions.open')}</Truncate> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
                <Link href={`${base}/domain${query}`} className={secondary}>
                  <Globe className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.domain')}</Truncate>
                </Link>
              </div>
            </div>

            <div className="mt-5 border-t border-border-default pt-5">
              {s.status === 'draft' && !s.hasPage && (
                <div className="flex flex-wrap items-center gap-4">
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">{t('showcase.site.notMade')}</p>
                  <Link href={editHref} className={primary}>
                    <Truncate>{t('showcase.site.finishPage')}</Truncate>
                  </Link>
                </div>
              )}
              {s.status === 'draft' && s.hasPage && (
                <div className="flex flex-wrap items-center gap-4">
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">
                    {t('showcase.site.notPublished', { days: SHOWCASE_TRIAL_DAYS, price: showcasePrice() })}
                  </p>
                  <button type="button" onClick={() => act('publish', t('showcase.site.nowLive'))} disabled={!!busy} className={primary}>
                    {spin('publish')} <Truncate>{t('showcase.site.publish')}</Truncate>
                  </button>
                </div>
              )}
              {s.status === 'live' && (
                <div className="flex flex-wrap items-center gap-4">
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">
                    {s.publishedAt ? t('showcase.site.onlineSince', { date: showcaseDay(s.publishedAt, locale, zone) }) : t('showcase.site.online')}
                  </p>
                  <button type="button" onClick={() => act('pause', t('showcase.site.nowPaused'))} disabled={!!busy} className={secondary}>
                    {spin('pause')} <Truncate>{t('showcase.site.pause')}</Truncate>
                  </button>
                </div>
              )}
              {s.status === 'paused' && (
                <div className="flex flex-wrap items-center gap-4">
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">
                    {unpaidOffline ? t('showcase.site.offlineUnpaid') : t('showcase.site.pausedNote')}
                  </p>
                  {!keep && (
                    <button type="button" onClick={() => act('resume', t('showcase.site.liveAgain'))} disabled={!!busy} className={primary}>
                      {spin('resume')} <Truncate>{t('showcase.site.goLive')}</Truncate>
                    </button>
                  )}
                </div>
              )}
            </div>
          </Card>
        </Reveal>

        <div className={s.status === 'draft' ? '' : 'grid grid-cols-1 items-start gap-6 max-md:gap-4 lg:grid-cols-2'}>
          {s.status !== 'draft' && (
            <Reveal className="min-w-0">
              <Card title={t('showcase.actions.hosting')}>
                <div className="space-y-2.5">
                  <Row label={t('showcase.site.status')} value={<span className={hosting.tone === 'warn' ? 'org-burgundy-text' : ''}>{hostingLabel}</span>} />
                  <Row label={t('showcase.site.price')} value={t('showcase.site.priceText', { price: showcasePrice(s.priceInr) })} />
                  {hosting.kind !== 'unbilled' && <Row label={t('showcase.site.autopay')} value={autopayLabel} />}
                </div>
                <LineCouponNote coupon={s.coupon} className="mt-3 text-sm text-foreground-secondary" />
                <HostingAction s={s} kind={hosting.kind} busy={busy} spin={spin} query={query} onAutopay={() => act('autopay', t('showcase.site.autopaySet'))} onAutopayOff={autopayOff} />
              </Card>
            </Reveal>
          )}

          <div className="min-w-0 space-y-6 max-md:space-y-4">
            {multilingual && (
              <Reveal delay={0.05}>
                <MultilingualCard siteId={s.id} tenantSlug={tenantSlug} initial={multilingual} />
              </Reveal>
            )}

            <Reveal delay={0.07}>
              <Card title={t('showcase.actions.enquiries')}>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-rose org-burgundy-text">
                    <Inbox className="h-5 w-5" />
                  </span>
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">
                    {s.unreadLeads > 0 ? t('showcase.site.newEnquiries', { count: s.unreadLeads }) : t('showcase.site.enquiriesArrive')}
                  </p>
                  <Link href={`${base}/leads${query}`} className={secondary}>
                    <Truncate>{t('showcase.site.openEnquiries')}</Truncate>
                  </Link>
                </div>
              </Card>
            </Reveal>

            {s.status !== 'draft' && (
              <Reveal delay={0.14}>
                <Card title={t('showcase.site.visitors')}>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-gold-soft org-gold-text">
                      <BarChart3 className="h-5 w-5" />
                    </span>
                    <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">
                      {t('showcase.site.visitorsBody')}
                    </p>
                    <Link href={analyticsHref} className={secondary}>
                      <Truncate>{t('showcase.site.openAnalytics')}</Truncate>
                    </Link>
                  </div>
                </Card>
              </Reveal>
            )}

            {!hasStore && s.status !== 'draft' && (
              <Card title={t('showcase.upgrade.title')}>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-sand org-burgundy-text">
                    <Store className="h-5 w-5" />
                  </span>
                  <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">{t('showcase.upgrade.body')}</p>
                  <Link href={`/dashboard/add-store${query}`} className={secondary}>
                    <Truncate>{t('showcase.upgrade.action')}</Truncate>
                  </Link>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
