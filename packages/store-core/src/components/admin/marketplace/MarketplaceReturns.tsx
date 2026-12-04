'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, PackageCheck, PackageX, Truck, X } from 'lucide-react'
import MobileCard from '@/components/admin/MobileCard'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { Badge, api, money, when } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { useActionToast } from '@/components/admin/kit/toast'
import { usePrompt } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ap } from '@/lib/shared/admin-path'
import type { ReturnDecision } from '@/lib/marketplace/adapter'
import type { ReturnRow } from '@/lib/marketplace/console'
import { CHANNEL_NAME, RETURN_STATUS, StatusPill, type Channel } from './queue-shared'

// Marketplace returns and RTOs. "Received / QC ok" brings the stock back (once); "QC failed"
// records the return without restocking. Approve, reject and pickup show where the row allows them.

const OPEN = ['initiated', 'in_transit', 'received']

type Step = ReturnDecision | 'qc_pass' | 'qc_fail'
const PROMPTS: Record<Step, { title: string; message: string; confirmLabel: string; defaultValue?: string }> = {
  approve: { title: 'Approve return', message: 'The marketplace is told you accept it. A comment is required.', confirmLabel: 'Approve', defaultValue: 'Return approved' },
  reject: {
    title: 'Reject return',
    message: "The buyer keeps the item and the order shows delivered again. Today is sent as the technician's visit date. Say why (required).",
    confirmLabel: 'Reject',
  },
  pickup: { title: 'Mark picked up', message: 'The marketplace is told you collected the item today. Add a note (optional).', confirmLabel: 'Mark picked up' },
  qc_pass: { title: 'Received and QC ok', message: 'The item is back and sellable; its stock is restored. Add a note (optional).', confirmLabel: 'Mark QC ok' },
  qc_fail: { title: 'QC failed', message: 'Stock is not restored. Say what was wrong (optional).', confirmLabel: 'Mark QC failed' },
}

// Where a claim is raised for channels that take none from here.
const CLAIMS_AT: Partial<Record<Channel | 'amazon', string>> = { amazon: 'in Seller Central', myntra: 'on the Myntra Partner Portal' }

export default function MarketplaceReturns({ channel }: { channel: Channel | 'amazon' }) {
  const name = CHANNEL_NAME[channel]
  const base = `/api/admin/${channel}`
  const scope = `${channel}_orders:write`
  const [scopeView, setScopeView] = useState<'open' | 'all'>('open')
  const [rows, setRows] = useState<ReturnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const prompt = usePrompt()
  const canWrite = useCanWrite(`${channel}_orders`)

  const load = useCallback(async () => {
    const r = await api<{ returns: ReturnRow[] }>(`${base}/console?view=returns&scope=${scopeView}`)
    setLoading(false)
    if (!r.ok) return setError(r.data.error || 'Could not load returns')
    setError(null)
    setRows(r.data.returns)
  }, [base, scopeView])
  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  async function act(row: ReturnRow, action: Step) {
    const p = PROMPTS[action]
    const note = await prompt({
      title: `${p.title}: ${row.external_return_id}`,
      message: p.message + (CLAIMS_AT[channel] ? ` This is recorded here only; raise any claim ${CLAIMS_AT[channel]}.` : ''),
      placeholder: 'Note',
      confirmLabel: p.confirmLabel,
      defaultValue: p.defaultValue,
    })
    if (note === null) return
    setBusy(`${action}:${row.id}`)
    const r = await api<{ message?: string }>(`${base}/returns/action`, { method: 'POST', json: { id: row.id, action, note: note.trim() || undefined } })
    setBusy(null)
    toast.result({ ok: r.ok, text: r.ok ? r.data.message : r.data.error })
    load()
  }

  const cannot = (r: ReturnRow, d: ReturnDecision) => !canWrite || !r.decisions?.includes(d)
  const rowActions = (r: ReturnRow): RowAction[] => [
    { key: 'approve', label: 'Approve', icon: Check, variant: 'accent', scope, hidden: cannot(r, 'approve'), busy: busy === `approve:${r.id}`, onSelect: () => act(r, 'approve') },
    { key: 'reject', label: 'Reject', icon: X, variant: 'danger', scope, hidden: cannot(r, 'reject'), busy: busy === `reject:${r.id}`, onSelect: () => act(r, 'reject') },
    { key: 'pickup', label: 'Mark picked up', icon: Truck, scope, hidden: cannot(r, 'pickup'), busy: busy === `pickup:${r.id}`, onSelect: () => act(r, 'pickup') },
    { key: 'pass', label: 'Received / QC ok', icon: PackageCheck, variant: 'accent', scope, hidden: !canWrite || !OPEN.includes(r.status), busy: busy === `qc_pass:${r.id}`, onSelect: () => act(r, 'qc_pass') },
    { key: 'fail', label: 'QC failed', icon: PackageX, variant: 'danger', scope, hidden: !canWrite || !OPEN.includes(r.status), busy: busy === `qc_fail:${r.id}`, onSelect: () => act(r, 'qc_fail') },
  ]

  const orderCell = (r: ReturnRow) => (
    <div className="min-w-0">
      <p className="text-foreground">{r.external_order_id ?? '-'}</p>
      {r.order_id && r.order_number && (
        <Link href={ap(`/admin/orders/${r.order_id}/view`)} className="text-xs text-accent-500 hover:underline">
          #{r.order_number}
        </Link>
      )}
    </div>
  )
  const statusCell = (r: ReturnRow) => (
    <div className="flex flex-wrap items-center gap-1">
      <StatusPill status={r.status} map={RETURN_STATUS} />
      {r.decision === 'approve' && r.status === 'initiated' && <Badge tone="green">Approved</Badge>}
    </div>
  )
  const stockCell = (r: ReturnRow) => (r.restocked ? <Badge tone="green">Restocked</Badge> : r.status === 'qc_failed' ? <Badge tone="muted">Not restocked</Badge> : <span className="text-foreground-muted">-</span>)

  const cols: DataCol<ReturnRow>[] = [
    { key: 'return', label: 'Return', render: r => <span className="font-medium text-foreground">{r.external_return_id}</span>, sort: r => r.external_return_id },
    { key: 'order', label: 'Order', render: orderCell },
    { key: 'type', label: 'Type', render: r => <Badge tone={r.return_type === 'rto' ? 'amber' : 'blue'}>{r.return_type === 'rto' ? 'RTO' : 'Customer'}</Badge> },
    { key: 'reason', label: 'Reason', hideBelow: 'lg', className: 'whitespace-normal', render: r => <span className="line-clamp-2 max-w-[240px] text-foreground-muted">{r.reason || '-'}</span> },
    { key: 'refund', label: 'Refund', num: true, hideBelow: 'xl', render: r => money(r.refund_amount == null ? null : Number(r.refund_amount), 2) },
    { key: 'status', label: 'Status', render: statusCell },
    { key: 'stock', label: 'Stock', render: stockCell },
    { key: 'updated', label: 'Updated', hideBelow: 'md', render: r => <span className="text-xs text-foreground-muted">{when(r.updated_at)}</span>, sort: r => r.updated_at },
  ]

  return (
    <DataTable<ReturnRow>
      rows={rows}
      cols={cols}
      rowKey={r => r.id}
      loading={loading}
      error={error}
      rowActions={rowActions}
      noun="returns"
      exportKey={`${channel}.returns`}
      toolbar={
        <>
          <div className="flex w-fit h-control gap-0.5 rounded-lg border border-border-default bg-surface-elevated p-0.5">
          {(['open', 'all'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setScopeView(s)}
              className={`flex items-center rounded-md px-3 text-xs font-medium ${scopeView === s ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
            >
              {s === 'open' ? 'Open' : 'All'}
            </button>
          ))}
          </div>
          <ExportButton exportKey={`${channel}.returns`} query={`scope=${scopeView}`} />
        </>
      }
      mobileCard={r => (
        <MobileCard>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{r.external_return_id}</p>
              {orderCell(r)}
            </div>
            {statusCell(r)}
          </div>
          {r.reason && <p className="mt-2 text-xs text-foreground-muted">{r.reason}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={r.return_type === 'rto' ? 'amber' : 'blue'}>{r.return_type === 'rto' ? 'RTO' : 'Customer'}</Badge>
            {stockCell(r)}
          </div>
          <RowActions actions={rowActions(r)} size="sm" className="mt-3" />
        </MobileCard>
      )}
      empty={{ title: scopeView === 'open' ? 'No open returns' : 'No returns yet', body: `${name} returns and RTOs appear here when ${name} reports them.` }}
    />
  )
}
