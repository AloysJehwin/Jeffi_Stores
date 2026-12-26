import Link from 'next/link'
import type { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import type { DateInput, Formatters } from '@jeffi/i18n'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import AdminSelect from '@/components/admin/AdminSelect'
import { ServerPagedItems, type PagedNode } from '@/components/admin/kit/infinite'
import { requireListAccess } from '@/lib/admin/list-access'
import { MobileSort, SortTh, type SortCol } from '@/components/admin/kit/list-sort'
import { getLoyaltyStats, listLoyaltyMembers, type LoyaltyMember, type LoyaltyStats } from '@/lib/loyalty/queries'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { TIER_KEYS, tierRank } from '@/lib/loyalty/tiers'
import { ap } from '@/lib/shared/admin-path'
import { queryOne } from '@/lib/shared/db'
import LoyaltySettingsForm from './LoyaltySettingsForm'
import { ExportButton } from '@/components/admin/export/ExportButton'
import ProgramSection, { PROGRAMS_PATH, filterButtonClass, filterInputClass } from './ProgramSection'
import { Stat } from './ProgramStat'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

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

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const sortCols = (t: T): SortCol[] => [
  { key: 'customer', label: t('programs.customer') },
  { key: 'tier', label: t('programs.tier') },
  { key: 'points', label: t('programs.points'), type: 'number' },
  { key: 'lifetime', label: t('programs.loyalty.everEarned'), type: 'number' },
  { key: 'updated_at', label: t('programs.loyalty.updated'), type: 'date' },
]

// The store's grouping, currency and time zone; India's output is unchanged.
const day = (value: DateInput, f: Formatters) => f.date(value, { day: 'numeric', month: 'short', year: 'numeric' })
// i18n-keys: admin.customers.programs.tiers.*
const tierLabel = (t: T, key: string) => t(`programs.tiers.${TIER_KEYS[tierRank(key)]}`)

const memberCard = (member: LoyaltyMember, host: string, t: T, f: Formatters): PagedNode => ({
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
          <p className="text-xs text-foreground-muted truncate" title={member.email}><Ltr>{member.email}</Ltr></p>
        </div>
        <span
          className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TIER_BADGE[member.tier] ?? TIER_BADGE.bronze}`}
        >
          {tierLabel(t, member.tier)}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-foreground-muted">
        <span className="min-w-0">
          {t.rich('programs.loyalty.cardPoints', {
            points: f.number(member.points),
            ever: f.number(member.lifetimePoints),
            b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
            s: chunks => <span>{chunks}</span>,
          })}
        </span>
        <span className="whitespace-nowrap">
          {day(member.updatedAt, f)}
        </span>
      </div>
    </Link>
  ),
})

const memberRow = (member: LoyaltyMember, host: string, t: T, f: Formatters): PagedNode => ({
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
      <p className="max-w-[240px] truncate text-xs text-foreground-muted" title={member.email}><Ltr>{member.email}</Ltr></p>
    </td>
    <td className="px-4 py-3">
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${TIER_BADGE[member.tier] ?? TIER_BADGE.bronze}`}
      >
        {tierLabel(t, member.tier)}
      </span>
    </td>
    <td className="px-4 py-3 text-end tabular-nums font-medium text-foreground">{f.number(member.points)}</td>
    <td className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{f.number(member.lifetimePoints)}</td>
    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">
      {day(member.updatedAt, f)}
    </td>
  </tr>
  ),
})

async function memberPage(page: number, q: { tier: string; search: string; sort?: string; dir?: string }, host: string, as: 'card' | 'row') {
  await requireListAccess(PROGRAMS_PATH)
  const t = await getTranslations('admin.customers')
  const f = await getStoreFormatters(await getLocale())
  const list = await listLoyaltyMembers({ page, pageSize: PAGE_SIZE, tier: q.tier, search: q.search, sort: new URLSearchParams({ sort: q.sort ?? '', dir: q.dir ?? '' }) })
  return { rows: list.members.map(r => (as === 'card' ? memberCard : memberRow)(r, host, t, f)), total: list.total }
}

export default async function LoyaltyProgram({ host, query }: { host: string; query: LoyaltyQuery }) {
  const t = await getTranslations('admin.customers')
  const locale = await getLocale()
  const f = await getStoreFormatters(locale)
  const cols = sortCols(t)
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
      title={t('programs.tabs.loyalty')}
      description={t('programs.loyalty.description')}
      on={settings.enabled}
      offNote={t('programs.loyalty.offNote')}
      siteControlsHref={ap('/admin/settings/site-controls', host)}
    >
      <WidgetArea area="customer_programs.loyalty.kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label={t('programs.members')} value={f.number(stats.members)} />
        <Stat
          label={t('programs.loyalty.outstanding')}
          value={f.number(stats.outstandingPoints)}
          hint={t('programs.loyalty.worth', { amount: f.money(outstandingValue) })}
        />
        <Stat label={t('programs.pointsRedeemed')} value={f.number(stats.redeemedPoints)} />
        <Stat
          label={t('programs.loyalty.byTier')}
          value={TIER_KEYS.map(key => stats.byTier[key] ?? 0).join(' / ')}
          hint={TIER_KEYS.map(key => tierLabel(t, key)).join(' / ')}
        />
      </WidgetArea>

      {settings.enabled && !campaign?.enabled ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          <span className="flex-1">
            {t('programs.loyalty.upgradeOff')}
          </span>
          <Link
            href={ap('/admin/campaigns/loyalty_tier_upgrade', host)}
            className="font-medium text-amber-700 underline hover:no-underline dark:text-amber-400"
          >
            {t('programs.loyalty.turnItOn')}
          </Link>
        </div>
      ) : (
        <p className="text-sm text-foreground-secondary">
          {t.rich('programs.loyalty.upgradeState', {
            state: campaign?.enabled ? 'on' : 'off',
            b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
            link: chunks => (
              <Link
                href={ap('/admin/campaigns/loyalty_tier_upgrade', host)}
                className="text-accent-600 hover:text-accent-700"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}

      <LoyaltySettingsForm initial={settings} />

      <div className="bg-surface-elevated rounded-xl border border-border-default">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border-default">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('programs.members')}</h3>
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
              placeholder={t('programs.loyalty.searchPlaceholder')}
              className={`${filterInputClass} min-w-0 flex-1 sm:flex-none`}
            />
            <AdminSelect
              name="tier"
              defaultValue={tier}
              sm
              className="w-36"
              options={[
                { value: '', label: t('programs.loyalty.allTiers') },
                ...TIER_KEYS.map(key => ({ value: key, label: tierLabel(t, key) })),
              ]}
            />
            <button type="submit" className={filterButtonClass}>
              {t('programs.filter')}
            </button>
          </form>
        </div>

        {list.members.length === 0 ? (
          <p className="p-8 text-center text-sm text-foreground-muted">
            {settings.enabled ? t('programs.loyalty.noMatch') : t('programs.loyalty.empty')}
          </p>
        ) : (
          <>
            {/* Mobile card list */}
            <div className="md:hidden px-4 pb-4">
              <MobileSort cols={cols} className="mb-3" />
              <ServerPagedItems
                wrap="div"
                wrapClassName="space-y-3"
                page={page}
                total={list.total}
                noun={t('programs.loyalty.noun')}
                items={list.members.map(r => memberCard(r, host, t, f))}
                loadPage={loadCards}
              />
            </div>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-start text-xs uppercase tracking-wide text-foreground-muted">
                    {cols.map(c => (
                      <SortTh key={c.key} col={c} align={c.type === 'number' ? 'right' : 'left'} className="px-4 py-3 font-medium" />
                    ))}
                  </tr>
                </thead>
                <ServerPagedItems
                  wrap="tbody"
                  page={page}
                  total={list.total}
                  noun={t('programs.loyalty.noun')}
                  items={list.members.map(r => memberRow(r, host, t, f))}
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
