import Link from 'next/link'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { RankedBars } from '@/components/admin/kit/charts'
import { numStr, pctStr } from '@/components/admin/kit/format'
import { MiniStat } from '@/components/admin/kit/stats'
import type { HomeInfra, HomeStores } from '@controller/lib/overviews/controller-home'
import { asPct } from './palette'
import { SectionLink } from './SectionLink'

const list = (status: string) => `/tenants?tab=list&status=${status}`

// Live and setting up take the theme's scales; suspended and churned keep the kit's warning and danger tones.
const SEGMENTS = [
  { key: 'live', label: 'Live', cls: 'bg-accent-600', href: list('active') },
  { key: 'setting_up', label: 'Setting up', cls: 'bg-primary-500', href: list('provisioning') },
  { key: 'suspended', label: 'Suspended', cls: 'bg-amber-500', href: list('suspended') },
  { key: 'churned', label: 'Churned', cls: 'bg-red-500', href: list('terminated') },
  { key: 'rejected', label: 'Rejected', cls: 'bg-secondary-300', href: list('rejected') },
] as const

/** Every store by status, and how this period's signups turned into live stores. */
export function StoresCard({ stores }: { stores: HomeStores }) {
  const s = stores.status
  const total = SEGMENTS.reduce((n, g) => n + s[g.key], 0)
  return (
    <DashCard className="h-full" title="Stores" hint={`${numStr(s.total)} in all`} action={<SectionLink href="/tenants?tab=list" label="All stores" />}>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-secondary" role="img" aria-label={SEGMENTS.map(g => `${g.label} ${s[g.key]}`).join(', ')}>
        {total > 0 && SEGMENTS.map(g => (s[g.key] > 0 ? <span key={g.key} className={g.cls} style={{ width: `${(s[g.key] / total) * 100}%` }} /> : null))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
        {SEGMENTS.filter(g => g.key !== 'rejected' || s.rejected > 0).map(g => (
          <li key={g.key}>
            <Link href={g.href} className="-mx-1 flex items-center justify-between gap-2 rounded-md px-1 py-1 text-xs hover:bg-surface-secondary">
              <span className="flex min-w-0 items-center gap-1.5 text-foreground-muted">
                <span className={`h-2 w-2 shrink-0 rounded-full ${g.cls}`} />
                <span className="truncate">{g.label}</span>
              </span>
              <span className="font-semibold tabular-nums text-foreground">{numStr(s[g.key])}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-0.5 border-t border-border-default pt-3">
        <MiniStat label="Waiting for a review" value={numStr(s.in_review)} href="/approvals" tone={s.in_review > 0 ? 'text-amber-600 dark:text-amber-400' : undefined} />
        <MiniStat label="Provisioning now" value={numStr(s.provisioning)} href={list('provisioning')} />
      </div>
      <div className="mt-3 rounded-xl bg-surface-secondary p-3">
        <p className="text-[11px] font-medium text-foreground-muted">Signup to live, this period</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-lg font-semibold tabular-nums text-foreground">{pctStr(stores.conversion.cur == null ? null : stores.conversion.cur * 100, 0)}</span>
          <DeltaChip value={asPct(stores.conversion.delta)} />
        </div>
        <p className="mt-0.5 text-[11px] text-foreground-muted">
          {numStr(stores.converted.cur)} of {numStr(stores.store_signups.cur)} new stores are live · {numStr(stores.went_live.cur)} finished provisioning
        </p>
      </div>
    </DashCard>
  )
}

const minutes = (m: number | null) => (m == null ? '–' : m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`)

/** Where stores run and what the provisioning worker has queued. */
export function InfraCard({ infra }: { infra: HomeInfra }) {
  const q = infra.queue
  return (
    <DashCard className="h-full" title="Infrastructure" hint="stores by region" action={<SectionLink href="/infrastructure" label="Clouds & nodes" />}>
      {infra.regions.length ? (
        <RankedBars items={infra.regions.map(r => ({ name: r.region, value: r.stores, sub: `${numStr(r.stores)} · ${numStr(r.live)} live` }))} />
      ) : (
        <p className="py-4 text-center text-xs text-foreground-muted">No stores are provisioned yet.</p>
      )}
      <div className="mt-3 space-y-0.5 border-t border-border-default pt-3">
        <MiniStat label="Pooled / dedicated servers" value={`${numStr(infra.pooled)} / ${numStr(infra.dedicated)}`} href="/instances?tab=list" />
        <MiniStat label="Provisioning queue" value={`${numStr(q.pending)} waiting · ${numStr(q.running)} running`} href="/instances" />
        <MiniStat label="Stuck over 30 minutes" value={numStr(q.stuck)} href="/instances" tone={q.stuck > 0 ? 'text-red-500' : undefined} />
        <MiniStat label="Oldest open job" value={minutes(q.oldest_minutes)} />
      </div>
    </DashCard>
  )
}
