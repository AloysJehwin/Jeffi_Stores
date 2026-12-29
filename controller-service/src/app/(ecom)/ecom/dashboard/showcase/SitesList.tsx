import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { BarChart3, CreditCard, ExternalLink, Globe, Inbox, Pencil, Rocket, Sparkles } from 'lucide-react'
import { ActionCorner } from '@/components/admin/kit/core'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import type { RevisionView } from '@controller/lib/showcase-builder/revisions'
import { hostingView } from '@controller/lib/showcase/hosting'
import HostText from '../_components/HostText'
import { Reveal, Zari } from '../../_ui/motion'
import { hostingText, type PricedSite } from './hosting-text'
import { nextStep, stepPays, type NextKind } from './next-step'
import { LiveFrame, Tilt } from './SitePreview'
import StatusChip from './StatusChip'
import Truncate from './Truncate'

const link = 'inline-flex max-w-full items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors max-md:min-h-control'
const primary = `${link} border-transparent ecom-accent-bg ecom-sheen text-white`
const secondary = `${link} border-border-default text-foreground hover:bg-surface-secondary`

// i18n-keys: controller.ecom.showcase.status.*, controller.ecom.shared.serviceStatus.live
function siteBadge(s: ShowcaseConsoleState): string {
  if (s.status === 'draft') return 'showcase.status.draft'
  if (s.status === 'paused') return s.pauseReason === 'unpaid' ? 'showcase.status.offlineUnpaid' : 'showcase.status.pausedByYou'
  return 'shared.serviceStatus.live'
}

/** A row's main button: the site page's next step, in the same words. A live site that needs nothing gets Edit. */
// i18n-keys: controller.ecom.showcase.next.*, controller.ecom.showcase.site.goLive, controller.ecom.showcase.actions.moveToSubscription
const STEP: Partial<Record<NextKind, string>> = {
  finish: 'showcase.next.finish.action',
  publish: 'showcase.next.publish.action',
  pay: 'showcase.next.pay.action',
  finishPay: 'showcase.next.pay.action',
  renew: 'showcase.next.renew.action',
  keep: 'showcase.next.renew.action',
  resume: 'showcase.site.goLive',
  move: 'showcase.actions.moveToSubscription',
}

// i18n-keys: controller.ecom.showcaseRevision.*
const REVISION: Record<RevisionView['status'], string> = {
  building: 'showcaseRevision.listBuilding',
  ready: 'showcaseRevision.listReady',
  failed: 'showcaseRevision.listFailed',
}

/** The owner's Showcase sites, newest first: each as it looks, with its pages (and a new version from a call, when one is open). */
export default function SitesList({ sites, tenantSlug, revisions = {} }: { sites: PricedSite[]; tenantSlug: string; revisions?: Record<string, RevisionView> }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  const solo = sites.length === 1
  return (
    <ul className={solo ? '' : 'grid grid-cols-1 gap-6 max-md:gap-4 xl:grid-cols-2'}>
      {sites.map((s, i) => {
        const base = `/dashboard/showcase/${s.id}`
        const hosting = hostingView(s)
        const words = hostingText(t, locale, s, hosting.kind)
        const kind = nextStep(s)
        const step = STEP[kind]
        const builder = `/onboard/showcase?site=${s.id}`
        const stepHref =
          kind === 'finish' ? builder : kind === 'finishPay' && s.checkoutUrl ? s.checkoutUrl : kind === 'move' ? `/dashboard/billing/subscribe${query}` : `${base}${query}#next-step`
        const live = s.status === 'live'
        const rev = revisions[s.id]
        return (
          <Reveal as="li" key={s.id} delay={Math.min(i, 5) * 0.07} className="min-w-0">
            <article className={`ecom-lift h-full overflow-hidden rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated ${solo ? 'xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]' : 'flex flex-col'}`}>
              <div className="org-gold-soft flex flex-col justify-center p-4 sm:p-6">
                <Tilt>
                  <div className="org-chrome relative overflow-hidden rounded-2xl max-md:rounded-xl border border-border-secondary shadow-lg shadow-black/10">
                    <div aria-hidden className="flex h-7 items-center gap-1.5 px-3">
                      <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-burgundy)' }} />
                      <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-gold)' }} />
                      <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-sage-deep)' }} />
                    </div>
                    {/* A phone sees the top of the site, so the name, its state and its step stay in the first screen. */}
                    <div className="overflow-hidden max-md:max-h-32">
                      <LiveFrame url={s.previewUrl} name={s.name} status={s.status} />
                    </div>
                    {live ? (
                      <a
                        href={s.previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t('showcase.next.openSite', { name: s.name })}
                        className="absolute inset-0 rounded-2xl max-md:rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--org-gold)]"
                      />
                    ) : (
                      // Nothing to open yet: a bigger target for the mouse; the name below is the link keyboards use.
                      <Link href={`${base}${query}`} aria-hidden tabIndex={-1} className="absolute inset-0" />
                    )}
                  </div>
                </Tilt>
              </div>

              <div className="flex min-w-0 flex-1 flex-col">
                <Zari />
                <div className="flex flex-1 flex-col p-5 max-md:p-4 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words font-display text-2xl font-black text-foreground">
                        <Link href={`${base}${query}`} className="hover:underline">
                          {s.name}
                        </Link>
                      </h2>
                      <a
                        href={s.previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex max-w-full items-center gap-1 font-mono text-sm text-foreground-secondary hover:text-foreground"
                      >
                        <HostText host={s.host} className="min-w-0" /> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                      {s.status !== 'draft' && (
                        <p className="mt-1.5 text-sm">
                          <span className={`font-semibold ${hosting.tone === 'warn' ? 'org-burgundy-text' : 'text-foreground'}`}>{words.label}</span>
                          {words.detail && <span className="text-foreground-secondary"> · {words.detail}</span>}
                        </p>
                      )}
                      {rev && (
                        <Link href={`${base}${query}`} className="mt-1.5 inline-flex max-w-full items-center gap-1.5 max-md:relative max-md:hit-44 text-sm font-semibold ecom-accent-text hover:underline">
                          <Sparkles className="h-4 w-4 shrink-0" /> <Truncate>{t(REVISION[rev.status])}</Truncate>
                        </Link>
                      )}
                    </div>
                    <StatusChip status={s.status}>{t(siteBadge(s))}</StatusChip>
                  </div>

                  <div className="mt-auto pt-4">
                    <div className="flex flex-wrap items-center gap-2 border-t border-border-default pt-4">
                      {step ? (
                        <Link href={stepHref} className={primary}>
                          {stepPays(kind) || kind === 'keep' || kind === 'move' ? <CreditCard className="h-4 w-4 shrink-0" /> : kind === 'finish' ? <Pencil className="h-4 w-4 shrink-0" /> : <Rocket className="h-4 w-4 shrink-0" />}{' '}
                          <Truncate>{t(step)}</Truncate>
                        </Link>
                      ) : (
                        <Link href={`${base}/edit${query}`} className={primary}>
                          <Pencil className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.edit')}</Truncate>
                        </Link>
                      )}
                      <ActionCorner className="flex min-w-0 flex-wrap items-center gap-2">
                        {step && kind !== 'finish' && (
                          <Link href={s.status === 'draft' ? builder : `${base}/edit${query}`} className={secondary}>
                            <Pencil className="h-4 w-4 shrink-0" /> <Truncate>{s.status === 'draft' ? t('showcase.actions.continueSetup') : t('showcase.actions.edit')}</Truncate>
                          </Link>
                        )}
                        <Link href={`${base}/leads${query}`} className={secondary}>
                          <Inbox className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.enquiries')}</Truncate>
                          {s.unreadLeads > 0 && <span className="shrink-0 whitespace-nowrap rounded-full ecom-accent-bg px-2 py-0.5 text-xs font-semibold text-white">{t('showcase.actions.newCount', { count: s.unreadLeads })}</span>}
                        </Link>
                        {s.status !== 'draft' && (
                          <Link href={`${base}/analytics${query}`} className={secondary}>
                            <BarChart3 className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.analytics')}</Truncate>
                          </Link>
                        )}
                        <Link href={`${base}/domain${query}`} className={secondary}>
                          <Globe className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.domain')}</Truncate>
                        </Link>
                      </ActionCorner>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </Reveal>
        )
      })}
    </ul>
  )
}
