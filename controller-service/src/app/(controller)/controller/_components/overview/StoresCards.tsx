import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { RankedBars } from '@/components/admin/kit/charts'
import { numStr, pctStr } from '@/components/admin/kit/format'
import { MiniStat } from '@/components/admin/kit/stats'
import type { HomeInfra, HomeStores } from '@controller/lib/overviews/controller-home'
import { asPct } from './palette'
import { NowTag } from './ActivityCards'
import { SectionLink } from './SectionLink'
import type { Translate } from '@controller/components/controller/infrastructure/format'

const list = (status: string) => `/tenants?tab=list&status=${status}`

// Live and setting up take the theme's scales; suspended and churned keep the kit's warning and danger tones.
const SEGMENTS = [
  { key: 'live', label: 'live', cls: 'bg-accent-600', href: list('active') },
  { key: 'setting_up', label: 'settingUp', cls: 'bg-primary-500', href: list('provisioning') },
  { key: 'suspended', label: 'suspended', cls: 'bg-amber-500', href: list('suspended') },
  { key: 'churned', label: 'churned', cls: 'bg-red-500', href: list('terminated') },
  { key: 'rejected', label: 'rejected', cls: 'bg-secondary-300', href: list('rejected') },
] as const

/** Every store by status, and how this period's signups turned into live stores. */
// i18n-keys: controller.console.overview.segments.*
export function StoresCard({ stores }: { stores: HomeStores }) {
  const t = useTranslations('controller.console')
  const s = stores.status
  const total = SEGMENTS.reduce((n, g) => n + s[g.key], 0)
  const name = (g: (typeof SEGMENTS)[number]) => t(`overview.segments.${g.label}`)
  return (
    <DashCard className="h-full" title={t('overview.cards.stores')} hint={t('overview.stores.total', { total: numStr(s.total) })} action={<SectionLink href="/tenants?tab=list" label={t('overview.allStores')} />}>
      <div dir="ltr" className="flex h-2.5 overflow-hidden rounded-full bg-surface-secondary" role="img" aria-label={SEGMENTS.map(g => t('overview.segments.count', { label: name(g), count: s[g.key] })).join(', ')}>
        {total > 0 && SEGMENTS.map(g => (s[g.key] > 0 ? <span key={g.key} className={g.cls} style={{ width: `${(s[g.key] / total) * 100}%` }} /> : null))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
        {SEGMENTS.filter(g => g.key !== 'rejected' || s.rejected > 0).map(g => (
          <li key={g.key}>
            <Link href={g.href} className="-mx-1 flex items-center justify-between gap-2 rounded-md px-1 py-1 max-md:min-h-control text-xs hover:bg-surface-secondary">
              <span className="flex min-w-0 items-center gap-1.5 text-foreground-muted">
                <span className={`h-2 w-2 shrink-0 rounded-full ${g.cls}`} />
                <span className="truncate" title={name(g)}>{name(g)}</span>
              </span>
              <span className="font-semibold tabular-nums text-foreground">{numStr(s[g.key])}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-0.5 border-t border-border-default pt-3">
        <MiniStat label={t('overview.stores.waitingReview')} value={numStr(s.in_review)} href="/approvals" tone={s.in_review > 0 ? 'text-amber-600 dark:text-amber-400' : undefined} />
        <MiniStat label={t('overview.stores.provisioningNow')} value={numStr(s.provisioning)} href={list('provisioning')} />
      </div>
      <div data-card="" className="mt-3 rounded-xl bg-surface-secondary p-3">
        <p className="text-[11px] font-medium text-foreground-muted">{t('overview.stores.signupToLive')}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-lg font-semibold tabular-nums text-foreground">{pctStr(stores.conversion.cur == null ? null : stores.conversion.cur * 100, 0)}</span>
          <DeltaChip value={asPct(stores.conversion.delta)} />
        </div>
        <p className="mt-0.5 text-[11px] text-foreground-muted">
          {t('overview.stores.conversion', { converted: numStr(stores.converted.cur), signups: numStr(stores.store_signups.cur), wentLive: numStr(stores.went_live.cur) })}
        </p>
      </div>
    </DashCard>
  )
}

const minutes = (t: Translate, m: number | null) =>
  m == null ? '–' : m < 60 ? t('overview.duration.minutes', { count: m }) : m < 2880 ? t('overview.duration.hours', { count: Math.round(m / 60) }) : t('overview.duration.days', { count: Math.round(m / 1440) })

/** Where stores run and what the provisioning worker has queued. */
export function InfraCard({ infra }: { infra: HomeInfra }) {
  const t = useTranslations('controller.console')
  const q = infra.queue
  return (
    <DashCard className="h-full" title={<>{t('overview.cards.infrastructure')}<NowTag /></>} hint={t('overview.infra.hint')} action={<SectionLink href="/infrastructure" label={t('nav.infrastructure')} />}>
      {infra.regions.length ? (
        <RankedBars items={infra.regions.map(r => ({ name: r.region === 'Not provisioned' ? t('overview.infra.notProvisioned') : r.region, value: r.stores, sub: t('overview.infra.regionSub', { stores: numStr(r.stores), live: numStr(r.live) }) }))} />
      ) : (
        <p className="py-4 text-center text-xs text-foreground-muted">{t('overview.infra.empty')}</p>
      )}
      <div className="mt-3 space-y-0.5 border-t border-border-default pt-3">
        <MiniStat label={t('overview.infra.pooledDedicated')} value={`${numStr(infra.pooled)} / ${numStr(infra.dedicated)}`} href="/instances?tab=list" />
        <MiniStat label={t('overview.infra.queue')} value={t('overview.infra.queueValue', { waiting: numStr(q.pending), running: numStr(q.running) })} href="/instances" />
        <MiniStat label={t('overview.infra.stuck')} value={numStr(q.stuck)} href="/instances" tone={q.stuck > 0 ? 'text-red-500' : undefined} />
        <MiniStat label={t('overview.infra.oldest')} value={minutes(t, q.oldest_minutes)} />
      </div>
    </DashCard>
  )
}
