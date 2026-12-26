import Link from 'next/link'
import type { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatNumber, type Formatters } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { ServerPagedItems, type PagedNode } from '@/components/admin/kit/infinite'
import { requireListAccess } from '@/lib/admin/list-access'
import { MobileSort, SortTh, type SortCol } from '@/components/admin/kit/list-sort'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { getReferralStats, listReferralSignups, type AdminReferralRow, type ReferralStats, type ReferralStatus } from '@/lib/referrals/queries'
import { getReferralSettings } from '@/lib/referrals/settings'
import { ap } from '@/lib/shared/admin-path'
import { queryOne } from '@/lib/shared/db'
import ReferralSettingsForm from './ReferralSettingsForm'
import { ExportButton } from '@/components/admin/export/ExportButton'
import ProgramSection, { PROGRAMS_PATH, filterButtonClass, filterInputClass } from './ProgramSection'
import { Stat } from './ProgramStat'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import Ltr from '@/components/ui/Ltr'

const PAGE_SIZE = 25
const NO_STATS: ReferralStats = {
  signups: 0,
  byStatus: { joined: 0, rewarded: 0, reversed: 0, capped: 0, rejected: 0 },
  pointsPaid: 0,
  referrers: 0,
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>

// i18n-keys: admin.customers.programs.status.*
const STATUS: Record<ReferralStatus, { className: string }> = {
  joined: { className: 'bg-surface-secondary text-foreground-secondary' },
  rewarded: { className: 'bg-green-500/10 text-green-700 dark:text-green-400' },
  reversed: { className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  capped: { className: 'bg-surface-secondary text-foreground-secondary' },
  rejected: { className: 'bg-red-500/10 text-red-700 dark:text-red-400' },
}

// i18n-keys: admin.customers.programs.rejectReason.*
const rejectReason = (t: T, reason: string) =>
  t.has(`programs.rejectReason.${reason}`) ? t(`programs.rejectReason.${reason}`) : reason

const day = (value: Parameters<Formatters['date']>[0], sf: Formatters) => sf.date(value, { day: 'numeric', month: 'short', year: 'numeric' })

export interface ReferralQuery {
  page: number
  status: string
  search: string
  sort?: string
  dir?: string
}

const sortCols = (t: T): SortCol[] => [
  { key: 'referrer', label: t('programs.referrer') },
  { key: 'friend', label: t('programs.friend') },
  { key: 'status', label: t('programs.referrals.status') },
  { key: 'points', label: t('programs.points'), type: 'number' },
  { key: 'signed_up_at', label: t('programs.referrals.joined'), type: 'date' },
]

const number = (value: number) => formatNumber(value)

const referralCard = (row: AdminReferralRow, host: string, t: T, sf: Formatters): PagedNode => ({
  key: String(row.id),
  node: (
    <div
      key={row.id}
      className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[row.status].className}`}
        >
          {t(`programs.status.${row.status}`)}
        </span>
        <span className="text-xs text-foreground-muted whitespace-nowrap">
          {day(row.signedUpAt, sf)}
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {[
          { role: t('programs.referrer'), person: row.referrer },
          { role: t('programs.friend'), person: row.friend },
        ].map(({ role, person }) => (
          <div key={role} className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{role}</p>
            <Link
              href={ap(`/admin/customers/${person.id}/view`, host)}
              className="block font-medium text-foreground hover:text-accent-600 truncate"
              title={person.name}
            >
              {person.name}
            </Link>
            <p className="text-xs text-foreground-muted truncate" title={person.email}><Ltr>{person.email}</Ltr></p>
          </div>
        ))}
      </div>
      {(row.rejectReason || row.points != null) && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          {row.rejectReason ? (
            <span className="text-foreground-muted">
              {rejectReason(t, row.rejectReason)}
            </span>
          ) : (
            <span />
          )}
          {row.points != null && (
            <span className="font-medium text-foreground whitespace-nowrap">
              {t('programs.referrals.pts', { points: number(row.points) })}
            </span>
          )}
        </div>
      )}
    </div>
  ),
})

const referralRow = (row: AdminReferralRow, host: string, t: T, sf: Formatters): PagedNode => ({
  key: String(row.id),
  node: (
  <tr key={row.id} className="border-t border-border-default">
    {[row.referrer, row.friend].map((person, i) => (
      <td key={i} className="px-4 py-3">
        <Link
          href={ap(`/admin/customers/${person.id}/view`, host)}
          className="font-medium text-foreground hover:text-accent-600"
        >
          {person.name}
        </Link>
        <p className="max-w-[240px] truncate text-xs text-foreground-muted" title={person.email}><Ltr>{person.email}</Ltr></p>
      </td>
    ))}
    <td className="px-4 py-3">
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[row.status].className}`}
      >
        {t(`programs.status.${row.status}`)}
      </span>
      {row.rejectReason && (
        <p className="mt-1 text-xs text-foreground-muted">
          {rejectReason(t, row.rejectReason)}
        </p>
      )}
    </td>
    <td className="px-4 py-3 text-end tabular-nums font-medium text-foreground">
      {row.points != null ? number(row.points) : '—'}
    </td>
    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">
      {day(row.signedUpAt, sf)}
    </td>
  </tr>
  ),
})

async function referralPage(page: number, q: { status: string; search: string; sort?: string; dir?: string }, host: string, as: 'card' | 'row') {
  await requireListAccess(PROGRAMS_PATH)
  const t = await getTranslations('admin.customers')
  const sf = await getStoreFormatters()
  const list = await listReferralSignups({ page, pageSize: PAGE_SIZE, status: q.status, search: q.search, sort: new URLSearchParams({ sort: q.sort ?? '', dir: q.dir ?? '' }) })
  return { rows: list.rows.map(r => (as === 'card' ? referralCard : referralRow)(r, host, t, sf)), total: list.total }
}

export default async function ReferralProgram({ host, query }: { host: string; query: ReferralQuery }) {
  const t = await getTranslations('admin.customers')
  const sf = await getStoreFormatters()
  const cols = sortCols(t)
  const { page, status, search, sort, dir } = query
  const [settings, loyalty, stats, list, campaign] = await Promise.all([
    getReferralSettings(),
    getLoyaltySettings(),
    getReferralStats().catch(() => NO_STATS),
    listReferralSignups({ page, pageSize: PAGE_SIZE, status, search, sort: new URLSearchParams({ sort: sort ?? '', dir: dir ?? '' }) }).catch(() => ({ rows: [], total: 0 })),
    queryOne<{ enabled: boolean }>(`SELECT enabled FROM campaigns WHERE kind = 'referral_invite'`).catch(() => null),
  ])
  const live = settings.enabled && loyalty.enabled

  async function loadCards(p: number) {
    'use server'
    return referralPage(p, { status, search, sort, dir }, host, 'card')
  }
  async function loadRows(p: number) {
    'use server'
    return referralPage(p, { status, search, sort, dir }, host, 'row')
  }
  const basePath = ap(PROGRAMS_PATH, host)

  return (
    <ProgramSection
      title={t('programs.tabs.referrals')}
      description={t('programs.referrals.description')}
      on={live}
      offNote={
        settings.enabled
          ? t('programs.referrals.offLoyalty')
          : t('programs.referrals.offNote')
      }
      siteControlsHref={ap('/admin/settings/site-controls', host)}
    >
      <WidgetArea area="customer_programs.referrals.kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat
          label={t('programs.referrals.friendsJoined')}
          value={number(stats.signups - stats.byStatus.rejected)}
          hint={t('programs.referrerCount', { count: stats.referrers, n: number(stats.referrers) })}
        />
        <Stat label={t('programs.rewarded')} value={number(stats.byStatus.rewarded)} />
        <Stat label={t('programs.referrals.pointsPaid')} value={number(stats.pointsPaid)} hint={t('programs.referrals.pointsPaidHint')} />
        <Stat label={t('programs.referrals.rejected')} value={number(stats.byStatus.rejected)} hint={t('programs.referrals.rejectedHint')} />
      </WidgetArea>

      <p className="text-sm text-foreground-secondary">
        {t.rich('programs.referrals.inviteState', {
          state: campaign?.enabled ? 'on' : 'off',
          b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
          link: chunks => (
            <Link href={ap('/admin/campaigns/referral_invite', host)} className="text-accent-600 hover:text-accent-700">
              {chunks}
            </Link>
          ),
        })}
      </p>

      <ReferralSettingsForm initial={settings} />

      <div className="bg-surface-elevated rounded-xl border border-border-default">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border-default">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('programs.referrals.title')}</h3>
            <ExportButton exportKey="referrals.list" filters={status ? { statuses: [status] } : undefined} />
          </div>
          <form method="get" action={basePath} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="tab" value="referrals" />
            {sort && <input type="hidden" name="sort" value={sort} />}
            {sort && dir && <input type="hidden" name="dir" value={dir} />}
            <input
              type="search"
              name="search"
              defaultValue={search}
              placeholder={t('programs.referrals.searchPlaceholder')}
              className={`${filterInputClass} min-w-0 flex-1 sm:flex-none`}
            />
            <AdminSelect
              name="status"
              defaultValue={status}
              sm
              className="w-40"
              options={[
                { value: '', label: t('programs.referrals.allStatuses') },
                ...(Object.keys(STATUS) as ReferralStatus[]).map(key => ({ value: key, label: t(`programs.status.${key}`) })),
              ]}
            />
            <button type="submit" className={filterButtonClass}>
              {t('programs.filter')}
            </button>
          </form>
        </div>

        {list.rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-foreground-muted">
            {live ? t('programs.referrals.noMatch') : t('programs.referrals.empty')}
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
                noun={t('programs.referrals.noun')}
                items={list.rows.map(r => referralCard(r, host, t, sf))}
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
                  noun={t('programs.referrals.noun')}
                  items={list.rows.map(r => referralRow(r, host, t, sf))}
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
