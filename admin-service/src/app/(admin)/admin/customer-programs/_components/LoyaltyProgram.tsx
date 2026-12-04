import Link from 'next/link'
import AdminSelect from '@/components/admin/AdminSelect'
import { ServerPagedItems, type PagedNode } from '@/components/admin/kit/infinite'
import { requireListAccess } from '@/lib/admin/list-access'
import { MobileSort, SortTh, type SortCol } from '@/components/admin/kit/list-sort'
import { getLoyaltyStats, listLoyaltyMembers, type LoyaltyMember, type LoyaltyStats } from '@/lib/loyalty/queries'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { TIER_KEYS, TIER_NAMES, tierName } from '@/lib/loyalty/tiers'
import { ap } from '@/lib/shared/admin-path'
import { queryOne } from '@/lib/shared/db'
import LoyaltySettingsForm from './LoyaltySettingsForm'
import { ExportButton } from '@/components/admin/export/ExportButton'
import ProgramSection, { PROGRAMS_PATH, Stat, filterButtonClass, filterInputClass } from './ProgramSection'

const PAGE_SIZE = 25
const NO_STATS: LoyaltyStats = { members: 0, outstandingPoints: 0, redeemedPoints: 0, byTier: {} }

const TIER_BADGE: Record<string, string> = {
  bronze: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  silver: 'bg-surface-secondary text-foreground',
  gold: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  platinum: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400',
}

export interface LoyaltyQuery {
  page: number
  tier: string
  search: string
  sort?: string
  dir?: string
}

const COLS: SortCol[] = [
  { key: 'customer', label: 'Customer' },
  { key: 'tier', label: 'Tier' },
  { key: 'points', label: 'Points', type: 'number' },
  { key: 'lifetime', label: 'Ever earned', type: 'number' },
  { key: 'updated_at', label: 'Updated', type: 'date' },
]

const number = (value: number) => value.toLocaleString('en-IN')

const memberCard = (member: LoyaltyMember, host: string): PagedNode => ({
  key: String(member.userId),
  node: (
    <Link
      key={member.userId}
      href={ap(`/admin/customers/${member.userId}/view`, host)}
      className="block bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-foreground truncate" title={member.name}>{member.name}</p>
          <p className="text-xs text-foreground-muted truncate" title={member.email}>{member.email}</p>
        </div>
        <span
          className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TIER_BADGE[member.tier] ?? TIER_BADGE.bronze}`}
        >
          {tierName(member.tier)}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-foreground-muted">
        <span className="min-w-0">
          <span className="font-medium text-foreground">{number(member.points)}</span> pts ·{' '}
          <span>{number(member.lifetimePoints)}</span> ever
        </span>
        <span className="whitespace-nowrap">
          {new Date(member.updatedAt).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </span>
      </div>
    </Link>
  ),
})

const memberRow = (member: LoyaltyMember, host: string): PagedNode => ({
  key: String(member.userId),
  node: (
  <tr key={member.userId} className="border-t border-border-default">
    <td className="px-4 py-3">
      <Link
        href={ap(`/admin/customers/${member.userId}/view`, host)}
        className="font-medium text-foreground hover:text-accent-600"
      >
        {member.name}
      </Link>
      <p className="text-xs text-foreground-muted">{member.email}</p>
    </td>
    <td className="px-4 py-3">
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TIER_BADGE[member.tier] ?? TIER_BADGE.bronze}`}
      >
        {tierName(member.tier)}
      </span>
    </td>
    <td className="px-4 py-3 text-right tabular-nums font-medium text-foreground">{number(member.points)}</td>
    <td className="px-4 py-3 text-right tabular-nums text-foreground-secondary">{number(member.lifetimePoints)}</td>
    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">
      {new Date(member.updatedAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}
    </td>
  </tr>
  ),
})

async function memberPage(page: number, q: { tier: string; search: string; sort?: string; dir?: string }, host: string, as: 'card' | 'row') {
  await requireListAccess(PROGRAMS_PATH)
  const list = await listLoyaltyMembers({ page, pageSize: PAGE_SIZE, tier: q.tier, search: q.search, sort: new URLSearchParams({ sort: q.sort ?? '', dir: q.dir ?? '' }) })
  return { rows: list.members.map(r => (as === 'card' ? memberCard : memberRow)(r, host)), total: list.total }
}

export default async function LoyaltyProgram({ host, query }: { host: string; query: LoyaltyQuery }) {
  const { page, tier, search, sort, dir } = query
  const [settings, stats, list, campaign] = await Promise.all([
    getLoyaltySettings(),
    getLoyaltyStats().catch(() => NO_STATS),
    listLoyaltyMembers({ page, pageSize: PAGE_SIZE, tier, search, sort: new URLSearchParams({ sort: sort ?? '', dir: dir ?? '' }) }).catch(() => ({ members: [], total: 0 })),
    queryOne<{ enabled: boolean }>(`SELECT enabled FROM campaigns WHERE kind = 'loyalty_tier_upgrade'`).catch(
      () => null
    ),
  ])

  async function loadCards(p: number) {
    'use server'
    return memberPage(p, { tier, search, sort, dir }, host, 'card')
  }
  async function loadRows(p: number) {
    'use server'
    return memberPage(p, { tier, search, sort, dir }, host, 'row')
  }
  const basePath = ap(PROGRAMS_PATH, host)
  const outstandingValue = Math.max(0, stats.outstandingPoints) * settings.pointValue

  return (
    <ProgramSection
      title="Loyalty"
      description="Points on delivered online orders, tiers, and reward coupons customers redeem from their account."
      on={settings.enabled}
      offNote="Loyalty is switched off. Customers don't earn points or see the Rewards page. The first time it's switched on, past orders are counted without emailing anyone."
      siteControlsHref={ap('/admin/settings/site-controls', host)}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Members" value={number(stats.members)} />
        <Stat
          label="Points outstanding"
          value={number(stats.outstandingPoints)}
          hint={`Worth ${outstandingValue.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })} in coupons`}
        />
        <Stat label="Points redeemed" value={number(stats.redeemedPoints)} />
        <Stat
          label="By tier"
          value={TIER_KEYS.map(key => stats.byTier[key] ?? 0).join(' / ')}
          hint={TIER_KEYS.map(key => TIER_NAMES[key]).join(' / ')}
        />
      </div>

      {settings.enabled && !campaign?.enabled ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          <span className="flex-1">
            Tier-upgrade emails are off, so customers who move up a tier aren&apos;t told. They&apos;re sent by the
            Loyalty Tier Upgrade campaign.
          </span>
          <Link
            href={ap('/admin/campaigns/loyalty_tier_upgrade', host)}
            className="font-medium text-amber-700 underline hover:no-underline dark:text-amber-400"
          >
            Turn it on
          </Link>
        </div>
      ) : (
        <p className="text-sm text-foreground-secondary">
          Tier-upgrade emails are sent by the Loyalty Tier Upgrade campaign, which is{' '}
          <span className="font-medium text-foreground">{campaign?.enabled ? 'on' : 'off'}</span>.{' '}
          <Link
            href={ap('/admin/campaigns/loyalty_tier_upgrade', host)}
            className="text-accent-600 hover:text-accent-700"
          >
            Open the campaign
          </Link>
        </p>
      )}

      <LoyaltySettingsForm initial={settings} />

      <div className="bg-surface-elevated rounded-xl border border-border-default">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border-default">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">Members</h3>
            <ExportButton exportKey="loyalty.members" filters={tier ? { tiers: [tier] } : undefined} />
          </div>
          <form method="get" action={basePath} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="tab" value="loyalty" />
            {sort && <input type="hidden" name="sort" value={sort} />}
            {sort && dir && <input type="hidden" name="dir" value={dir} />}
            <input
              type="search"
              name="search"
              defaultValue={search}
              placeholder="Name, email or phone"
              className={`${filterInputClass} min-w-0 flex-1 sm:flex-none`}
            />
            <AdminSelect
              name="tier"
              defaultValue={tier}
              sm
              className="w-36"
              options={[
                { value: '', label: 'All tiers' },
                ...TIER_KEYS.map(key => ({ value: key, label: TIER_NAMES[key] })),
              ]}
            />
            <button type="submit" className={filterButtonClass}>
              Filter
            </button>
          </form>
        </div>

        {list.members.length === 0 ? (
          <p className="p-8 text-center text-sm text-foreground-muted">
            {settings.enabled ? 'No members match.' : 'Members appear here once the program is switched on.'}
          </p>
        ) : (
          <>
            {/* Mobile card list */}
            <div className="md:hidden px-4 pb-4">
              <MobileSort cols={COLS} className="mb-3" />
              <ServerPagedItems
                wrap="div"
                wrapClassName="space-y-3"
                page={page}
                total={list.total}
                noun="members"
                items={list.members.map(r => memberCard(r, host))}
                loadPage={loadCards}
              />
            </div>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-foreground-muted">
                    {COLS.map(c => (
                      <SortTh key={c.key} col={c} align={c.type === 'number' ? 'right' : 'left'} className="px-4 py-3 font-medium" />
                    ))}
                  </tr>
                </thead>
                <ServerPagedItems
                  wrap="tbody"
                  page={page}
                  total={list.total}
                  noun="members"
                  items={list.members.map(r => memberRow(r, host))}
                  loadPage={loadRows}
                />
              </table>
            </div>
          </>
        )}
      </div>
    </ProgramSection>
  )
}
