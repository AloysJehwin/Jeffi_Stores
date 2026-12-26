import type { ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatList, intlTag } from '@jeffi/i18n'
import type { SetupOutcome } from '@/lib/tenant-registry/provisioning'
import { Badge, primaryBtn, secondaryBtn } from '../../onboard/ui'

const KEPT = ['database', 'media', 'config'] as const

/** Title and badge for a stopped or closed store; `t` is a controller.ecom translator. */
export function outcomeHeading(t: ReturnType<typeof useTranslations>, o: SetupOutcome): { title: string; badge: string; tone: 'peach' | 'muted' } {
  const title = o.wentLive ? t('console.closed.closedTitle') : t('console.closed.stoppedTitle')
  if (o.state === 'archived') return { title, badge: t('console.closed.dataKept'), tone: 'peach' }
  return { title, badge: o.wentLive ? t('console.closed.badgeClosed') : t('console.closed.badgeStopped'), tone: 'muted' }
}

/** A stopped or deprovisioned store, for its owner: what happened, what was kept and what they can do next. */
export default function StoreClosed({ outcome: o, slug, zone, heading = true }: { outcome: SetupOutcome; slug: string; /** The store's IANA time zone. */ zone: string; heading?: boolean }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const day = (s: string) => new Date(s).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: zone })
  const host = `${slug}.jeffistores.in`
  const b = (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>
  // i18n-keys: controller.ecom.console.closed.kept.*
  const kept = o.archive ? KEPT.filter(k => o.archive![k]).map(k => t(`console.closed.kept.${k}`)) : []
  const h = outcomeHeading(t, o)
  return (
    <div className="min-w-0 space-y-3">
      {heading && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-words text-sm font-medium text-foreground">{h.title}</span>
          <Badge tone={h.tone}>{h.badge}</Badge>
        </div>
      )}
      <p className="text-sm text-foreground-secondary break-words">
        {o.wentLive
          ? o.closedAt
            ? t.rich('console.closed.wasClosedOn', { b, host, date: day(o.closedAt) })
            : t.rich('console.closed.wasClosed', { b, host })
          : o.closedAt
            ? t.rich('console.closed.stoppedOn', { b, host, date: day(o.closedAt) })
            : t.rich('console.closed.stopped', { b, host })}{' '}
        {o.archive && kept.length
          ? t('console.closed.keptUntil', { count: kept.length, list: formatList(kept, locale), date: day(o.archive.expiresAt) })
          : o.closed
            ? t('console.closed.nothingKept')
            : ''}
      </p>
      {o.reapply ? (
        <Link href="/onboard?again=1" className={`${primaryBtn} w-full max-w-full text-center max-md:min-h-control sm:w-auto`}>
          {o.archive ? t('console.closed.setUpRestore') : t('console.closed.setUp')}
        </Link>
      ) : (
        o.closed && (
          <a href="mailto:support@jeffistores.in" className={`${secondaryBtn} w-full max-w-full text-center max-md:min-h-control sm:w-auto`}>
            {t('console.closed.support')}
          </a>
        )
      )}
    </div>
  )
}
