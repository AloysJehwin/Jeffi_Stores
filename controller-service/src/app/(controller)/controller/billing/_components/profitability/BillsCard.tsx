import { DashCard } from '@/components/admin/dashboard'
import { Badge } from '@/components/admin/kit/core'
import type { Period } from '@/lib/overview/period'
import type { ManualBillRow } from '@controller/lib/costs/manual'
import type { BillSource } from '@controller/lib/costs/sources'
import { BILL_GAPS, SPEND_GROUP_LABEL, billerLabel, type SpendGroup, type StoreOption } from '@controller/lib/overviews/profitability'
import BillsActions, { DeleteBillButton } from './BillsActions'
import { inr } from './palette'

const th = 'pb-2 pr-3 last:pr-0 text-left text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 pr-3 last:pr-0 text-sm text-foreground'

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '–'

function SourceStatus({ s }: { s: BillSource }) {
  if (!s.configured) return <Badge tone="muted">Not set up</Badge>
  if (s.podOnly) return <Badge tone="blue">Production only</Badge>
  if (s.sync?.last_error) return <Badge tone="red">Last sync failed</Badge>
  if (s.sync?.last_ok_at) return <Badge tone="green">Connected</Badge>
  return <Badge tone="blue">Set up, not synced</Badge>
}

/** One bill source: what it covers, whether it is set up, its last sync, and what setting it up takes. */
export function SourceTile({ s }: { s: BillSource }) {
  return (
    <li className="min-w-0 rounded-xl bg-surface-secondary p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{s.label}</p>
        <SourceStatus s={s} />
      </div>
      <p className="mt-1 text-xs text-foreground-muted">{s.covers}</p>
      {s.configured && s.podOnly ? (
        <p className="mt-2 text-xs text-foreground">
          Signs in with the controller pod&apos;s identity, so it syncs in production, not on this machine.
        </p>
      ) : s.configured ? (
        <>
          {s.sync?.last_ok_at && (
            <p className="mt-2 text-xs text-foreground">
              Synced {when(s.sync.last_ok_at)}: {s.sync.rows} rows, {inr(s.sync.amount_inr)} for {s.sync.range_from} to {s.sync.range_to}
            </p>
          )}
          {s.sync?.last_error && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
              {when(s.sync.last_run_at)}: {s.sync.last_error}
            </p>
          )}
          {s.calls && (
            <p className={`mt-2 text-xs ${s.calls.today >= s.calls.limit ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>
              API calls today: {s.calls.today} of {s.calls.limit}
              {s.calls.today >= s.calls.limit ? ', none left until midnight UTC' : ''}
            </p>
          )}
          {s.notes.length > 0 && <p className="mt-2 text-[11px] text-foreground-muted">{s.notes.join(' ')}</p>}
        </>
      ) : (
        <div className="mt-2 space-y-1 text-xs text-foreground">
          {s.missing.length > 0 && (
            <p>
              <span className="font-medium">Needs: </span>
              <code className="[overflow-wrap:anywhere]">{s.missing.join(', ')}</code>
            </p>
          )}
          {s.setup.map(x => (
            <p key={x} className="[overflow-wrap:anywhere]">
              {x}
            </p>
          ))}
        </div>
      )}
    </li>
  )
}

/** The real bills behind the page: each source's state, bills entered by hand, and what still can't be pulled. */
export function BillsCard({
  sources,
  bills,
  period,
  stores,
  tenant,
}: {
  sources: BillSource[]
  bills: ManualBillRow[]
  period: Period
  stores: StoreOption[]
  tenant: string
}) {
  const storeName = (id: string | null) => (id ? stores.find(s => s.id === id)?.name ?? 'a removed store' : 'Whole platform')
  const shown = tenant ? bills.filter(b => b.tenant_id === tenant) : bills
  return (
    <DashCard title="Bills" hint={tenant ? 'shared bills are not split per store' : 'real bills, synced daily or entered by hand'}>
      <BillsActions period={period} stores={stores} tenant={tenant} />
      <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {sources.map(s => (
          <SourceTile key={s.source} s={s} />
        ))}
      </ul>

      <h4 className="mt-5 mb-1 text-xs font-semibold text-foreground">Entered by hand{tenant ? ' for this store' : ''}</h4>
      {shown.length === 0 ? (
        <p className="py-3 text-xs text-foreground-muted">No bill entered by hand overlaps this period.</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className={th}>Provider</th>
                <th className={th}>For</th>
                <th className={th}>Period</th>
                <th className={th}>Store</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>By</th>
                <th className={`${th} w-10`}>
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {shown.map(b => (
                <tr key={b.id}>
                  <td className={td}>
                    <span className="block font-medium">{billerLabel(b.provider)}</span>
                    <span className="block text-[11px] text-foreground-muted">{[b.service, b.ref && `#${b.ref}`, b.note].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className={td}>{b.category === 'credits' ? 'Credit' : SPEND_GROUP_LABEL[b.category as SpendGroup] ?? b.category}</td>
                  <td className={`${td} tabular-nums`}>{b.from === b.to ? b.from : `${b.from} to ${b.to}`}</td>
                  <td className={td}>{storeName(b.tenant_id)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    <span className="block font-semibold">{inr(b.amount_inr)}</span>
                    {b.currency !== 'INR' && <span className="block text-[11px] text-foreground-muted">{`${b.currency} ${b.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</span>}
                  </td>
                  <td className={`${td} text-xs text-foreground-muted`}>{b.created_by ?? '–'}</td>
                  <td className={`${td} text-right`}>
                    <DeleteBillButton id={b.id} label={`${billerLabel(b.provider)} ${b.from}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="mt-5 mb-2 text-xs font-semibold text-foreground">Still not pulled</h4>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {BILL_GAPS.map(g => (
          <li key={g.key} className="min-w-0 rounded-xl border border-border-default p-3">
            <p className="text-sm font-semibold text-foreground">{g.title}</p>
            <p className="mt-1 text-xs text-foreground-muted">{g.body}</p>
            <p className="mt-2 text-xs text-foreground">{g.needs}</p>
          </li>
        ))}
      </ul>
    </DashCard>
  )
}
