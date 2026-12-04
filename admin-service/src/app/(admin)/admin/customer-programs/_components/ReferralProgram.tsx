import Link from 'next/link'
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
import ProgramSection, { PROGRAMS_PATH, Stat, filterButtonClass, filterInputClass } from './ProgramSection'

const PAGE_SIZE = 25
const NO_STATS: ReferralStats = {
  signups: 0,
  byStatus: { joined: 0, rewarded: 0, reversed: 0, capped: 0, rejected: 0 },
  pointsPaid: 0,
  referrers: 0,
}

const STATUS: Record<ReferralStatus, { label: string; className: string }> = {
  joined: { label: 'Joined', className: 'bg-surface-secondary text-foreground-secondary' },
  rewarded: { label: 'Rewarded', className: 'bg-green-500/10 text-green-700 dark:text-green-400' },
  reversed: { label: 'Taken back', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  capped: { label: 'Yearly limit', className: 'bg-surface-secondary text-foreground-secondary' },
  rejected: { label: 'Rejected', className: 'bg-red-500/10 text-red-700 dark:text-red-400' },
}

const REJECT_REASON: Record<string, string> = {
  self: 'Referred themselves',
  same_phone: 'Same phone as referrer',
  same_email: 'Same email as referrer',
  same_device: "Signed up on the referrer's device",
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export interface ReferralQuery {
  page: number
  status: string
  search: string
  sort?: string
  dir?: string
}

const COLS: SortCol[] = [
  { key: 'referrer', label: 'Referrer' },
  { key: 'friend', label: 'Friend' },
  { key: 'status', label: 'Status' },
  { key: 'points', label: 'Points', type: 'number' },
  { key: 'signed_up_at', label: 'Joined', type: 'date' },
]

const number = (value: number) => value.toLocaleString('en-IN')

const referralCard = (row: AdminReferralRow, host: string): PagedNode => ({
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
          {STATUS[row.status].label}
        </span>
        <span className="text-xs text-foreground-muted whitespace-nowrap">
          {formatDate(row.signedUpAt)}
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {[
          { role: 'Referrer', person: row.referrer },
          { role: 'Friend', person: row.friend },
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
            <p className="text-xs text-foreground-muted truncate" title={person.email}>{person.email}</p>
          </div>
        ))}
      </div>
      {(row.rejectReason || row.points != null) && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          {row.rejectReason ? (
            <span className="text-foreground-muted">
              {REJECT_REASON[row.rejectReason] ?? row.rejectReason}
            </span>
          ) : (
            <span />
          )}
          {row.points != null && (
            <span className="font-medium text-foreground whitespace-nowrap">
              {number(row.points)} pts
            </span>
          )}
        </div>
      )}
    </div>
  ),
})

const referralRow = (row: AdminReferralRow, host: string): PagedNode => ({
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
        <p className="text-xs text-foreground-muted">{person.email}</p>
      </td>
    ))}
    <td className="px-4 py-3">
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[row.status].className}`}
      >
        {STATUS[row.status].label}
      </span>
      {row.rejectReason && (
        <p className="mt-1 text-xs text-foreground-muted">
          {REJECT_REASON[row.rejectReason] ?? row.rejectReason}
        </p>
      )}
    </td>
    <td className="px-4 py-3 text-right tabular-nums font-medium text-foreground">
      {row.points != null ? number(row.points) : '—'}
    </td>
    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">
      {formatDate(row.signedUpAt)}
    </td>
  </tr>
  ),
})

async function referralPage(page: number, q: { status: string; search: string; sort?: string; dir?: string }, host: string, as: 'card' | 'row') {
  await requireListAccess(PROGRAMS_PATH)
  const list = await listReferralSignups({ page, pageSize: PAGE_SIZE, status: q.status, search: q.search, sort: new URLSearchParams({ sort: q.sort ?? '', dir: q.dir ?? '' }) })
  return { rows: list.rows.map(r => (as === 'card' ? referralCard : referralRow)(r, host)), total: list.total }
}

export default async function ReferralProgram({ host, query }: { host: string; query: ReferralQuery }) {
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
      title="Refer & Earn"
      description="Customers share a personal link and earn loyalty points when a friend's first order is delivered."
      on={live}
      offNote={
        settings.enabled
          ? 'Refer & Earn is switched on but loyalty is off, so no rewards can be paid. Turn loyalty on first.'
          : "Refer & Earn is switched off. Customers don't see their referral link."
      }
      siteControlsHref={ap('/admin/settings/site-controls', host)}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat
          label="Friends joined"
          value={number(stats.signups - stats.byStatus.rejected)}
          hint={`${number(stats.referrers)} referrers`}
        />
        <Stat label="Rewarded" value={number(stats.byStatus.rewarded)} />
        <Stat label="Points paid" value={number(stats.pointsPaid)} hint="Net of rewards taken back" />
        <Stat label="Rejected" value={number(stats.byStatus.rejected)} hint="Self-referrals blocked" />
      </div>

      <p className="text-sm text-foreground-secondary">
        Invitation emails are sent by the Referral Invite campaign, which is{' '}
        <span className="font-medium text-foreground">{campaign?.enabled ? 'on' : 'off'}</span>.{' '}
        <Link href={ap('/admin/campaigns/referral_invite', host)} className="text-accent-600 hover:text-accent-700">
          Open the campaign
        </Link>
      </p>

      <ReferralSettingsForm initial={settings} />

      <div className="bg-surface-elevated rounded-xl border border-border-default">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border-default">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">Referrals</h3>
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
              placeholder="Name or email"
              className={`${filterInputClass} min-w-0 flex-1 sm:flex-none`}
            />
            <AdminSelect
              name="status"
              defaultValue={status}
              sm
              className="w-40"
              options={[
                { value: '', label: 'All statuses' },
                ...(Object.keys(STATUS) as ReferralStatus[]).map(key => ({ value: key, label: STATUS[key].label })),
              ]}
            />
            <button type="submit" className={filterButtonClass}>
              Filter
            </button>
          </form>
        </div>

        {list.rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-foreground-muted">
            {live ? 'No referrals match.' : 'Referrals appear here once the program is switched on.'}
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
                noun="referrals"
                items={list.rows.map(r => referralCard(r, host))}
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
                  noun="referrals"
                  items={list.rows.map(r => referralRow(r, host))}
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
