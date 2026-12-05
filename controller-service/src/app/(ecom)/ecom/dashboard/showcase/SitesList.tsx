import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { BarChart3, CreditCard, ExternalLink, Globe, Inbox, Pencil } from 'lucide-react'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { hostingView, type HostingKind } from '@controller/lib/showcase/hosting'
import HostText from '../_components/HostText'
import { hostingText } from './hosting-text'

const link = 'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors'
const primary = `${link} ecom-accent-bg text-white`
const secondary = `${link} border border-border-default text-foreground hover:bg-surface-secondary`

// i18n-keys: controller.ecom.showcase.status.*, controller.ecom.shared.serviceStatus.live
function siteBadge(s: ShowcaseConsoleState): [string, string] {
  if (s.status === 'draft') return ['showcase.status.draft', 'org-sand text-foreground-secondary']
  if (s.status === 'paused') return [s.pauseReason === 'unpaid' ? 'showcase.status.offlineUnpaid' : 'showcase.status.pausedByYou', 'org-peach text-foreground']
  return ['shared.serviceStatus.live', 'bg-[var(--console-sage)] text-[var(--console-sage-deep)]']
}

/** The one hosting step a site's row offers, when it needs the owner. */
// i18n-keys: controller.ecom.showcase.actions.*
const NEXT: Partial<Record<HostingKind, string>> = {
  trial: 'showcase.actions.setUpAutopay',
  approve: 'showcase.actions.approveAutopay',
  lapsed: 'showcase.actions.keepOnline',
  halted: 'showcase.actions.keepOnline',
  legacy: 'showcase.actions.moveToSubscription',
}

/** The owner's Showcase sites, newest first, each with its pages. */
export default function SitesList({ sites, tenantSlug }: { sites: ShowcaseConsoleState[]; tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  return (
    <ul className="space-y-4">
      {sites.map(s => {
        const base = `/dashboard/showcase/${s.id}`
        const [label, cls] = siteBadge(s)
        const hosting = hostingView(s)
        const words = hostingText(t, locale, s, hosting.kind)
        const next = NEXT[hosting.kind]
        const nextHref = hosting.kind === 'approve' && s.checkoutUrl ? s.checkoutUrl : hosting.kind === 'legacy' ? `/dashboard/billing/subscribe${query}` : `${base}${query}`
        return (
          <li key={s.id} className="rounded-2xl border border-border-default bg-surface-elevated p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words font-display text-xl font-black text-foreground">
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
                    <span className={hosting.tone === 'warn' ? 'font-semibold text-[#8a2e1f]' : 'font-semibold text-foreground'}>{words.label}</span>
                    {words.detail && <span className="text-foreground-secondary"> · {words.detail}</span>}
                  </p>
                )}
              </div>
              <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{t(label)}</span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-border-default pt-4">
              {next && (
                <Link href={nextHref} className={primary}>
                  <CreditCard className="h-4 w-4" /> {t(next)}
                </Link>
              )}
              {s.status === 'draft' ? (
                <Link href={`/onboard/showcase?site=${s.id}`} className={primary}>
                  <Pencil className="h-4 w-4" /> {t('showcase.actions.continueSetup')}
                </Link>
              ) : (
                <Link href={`${base}/edit${query}`} className={next ? secondary : primary}>
                  <Pencil className="h-4 w-4" /> {t('showcase.actions.edit')}
                </Link>
              )}
              <Link href={`${base}/leads${query}`} className={secondary}>
                <Inbox className="h-4 w-4" /> {t('showcase.actions.enquiries')}
                {s.unreadLeads > 0 && <span className="rounded-full ecom-accent-bg px-2 py-0.5 text-xs font-semibold text-white">{t('showcase.actions.newCount', { count: s.unreadLeads })}</span>}
              </Link>
              <Link href={`${base}/analytics${query}`} className={secondary}>
                <BarChart3 className="h-4 w-4" /> {t('showcase.actions.analytics')}
              </Link>
              <Link href={`${base}/domain${query}`} className={secondary}>
                <Globe className="h-4 w-4" /> {t('showcase.actions.domain')}
              </Link>
              <Link href={`${base}${query}`} className={secondary}>
                <CreditCard className="h-4 w-4" /> {t('showcase.actions.hosting')}
              </Link>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
