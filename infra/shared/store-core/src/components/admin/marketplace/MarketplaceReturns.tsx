'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check, PackageCheck, PackageX, Truck, X } from 'lucide-react'
import MobileCard from '@/components/admin/MobileCard'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { Badge, api, money, when } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { usePrompt } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { AddListCards, ListCards } from '@/components/admin/widgets/ListCards'
import { ap } from '@/lib/shared/admin-path'
import type { ReturnDecision } from '@/lib/marketplace/adapter'
import type { ReturnRow } from '@/lib/marketplace/console'
import { CHANNEL_NAME, RETURN_STATUS, StatusPill, type Channel } from './queue-shared'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import Ltr from '@/components/ui/Ltr'
import { consoleApiBase } from '@/lib/marketplace/channels'
import ReturnPiecesCheck from './ReturnPiecesCheck'

// Marketplace returns and RTOs. "Received / QC ok" brings the stock back (once); "QC failed"
// records the return without restocking. Approve, reject and pickup show where the row allows them.

const OPEN = ['initiated', 'in_transit', 'received']

type Step = ReturnDecision | 'qc_pass' | 'qc_fail'
type Prompt = { title: string; message: string; confirmLabel: string; defaultValue?: string }

// The default approval comment is sent to the marketplace, so it stays in English.
const prompts = (t: ReturnType<typeof useTranslations>): Record<Step, Prompt> => ({
  approve: { title: t('marketplace.returns.prompts.approve.title'), message: t('marketplace.returns.prompts.approve.message'), confirmLabel: t('marketplace.returns.actions.approve'), defaultValue: 'Return approved' },
  reject: { title: t('marketplace.returns.prompts.reject.title'), message: t('marketplace.returns.prompts.reject.message'), confirmLabel: t('marketplace.returns.actions.reject') },
  pickup: { title: t('marketplace.returns.actions.pickup'), message: t('marketplace.returns.prompts.pickup.message'), confirmLabel: t('marketplace.returns.actions.pickup') },
  qc_pass: { title: t('marketplace.returns.prompts.qcPass.title'), message: t('marketplace.returns.prompts.qcPass.message'), confirmLabel: t('marketplace.returns.prompts.qcPass.confirm') },
  qc_fail: { title: t('marketplace.returns.actions.fail'), message: t('marketplace.returns.prompts.qcFail.message'), confirmLabel: t('marketplace.returns.prompts.qcFail.confirm') },
})

// Channels that take no claim from here; the note says where to raise one.
const CLAIMS_ELSEWHERE: (Channel | 'amazon')[] = ['amazon', 'myntra']

export default function MarketplaceReturns({ channel }: { channel: Channel | 'amazon' }) {
  const t = useTranslations('admin.marketing')
  const name = CHANNEL_NAME[channel]
  const base = consoleApiBase(channel)
  const scope = `${channel}_orders:write`
  const [scopeView, setScopeView] = useState<'open' | 'all'>('open')
  const [rows, setRows] = useState<ReturnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const prompt = usePrompt()
  const canWrite = useCanWrite(`${channel}_orders`)
  const cardsOpener = useRef<(() => void) | null>(null)
  // A return with its lines known is checked piece by piece; the others take one answer.
  const [checking, setChecking] = useState<{ row: ReturnRow; bad: boolean } | null>(null)

  // Only the latest load lands (open/all switched mid-flight).
  const seq = useRef(0)
  const load = useCallback(async (quiet = false) => {
    const n = ++seq.current
    const r = await api<{ returns: ReturnRow[] }>(`${base}/console?view=returns&scope=${scopeView}`)
    if (n !== seq.current) return
    setLoading(false)
    if (!r.ok) return quiet ? undefined : setError(r.data.error || t('marketplace.returns.loadFailed'))
    setError(null)
    setRows(r.data.returns)
  }, [base, scopeView, t])
  useEffect(() => {
    setLoading(true)
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  async function act(row: ReturnRow, action: Step) {
    if ((action === 'qc_pass' || action === 'qc_fail') && row.pieces?.length) return setChecking({ row, bad: action === 'qc_fail' })
    const p = prompts(t)[action]
    // i18n-keys: admin.marketing.marketplace.returns.claims.*
    const claim = CLAIMS_ELSEWHERE.includes(channel) ? ` ${t(`marketplace.returns.claims.${channel}`)}` : ''
    const note = await prompt({
      title: `${p.title}: ${row.external_return_id}`,
      message: p.message + claim,
      placeholder: t('marketplace.returns.note'),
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
    { key: 'approve', label: t('marketplace.returns.actions.approve'), icon: Check, variant: 'accent', scope, hidden: cannot(r, 'approve'), busy: busy === `approve:${r.id}`, onSelect: () => act(r, 'approve') },
    { key: 'reject', label: t('marketplace.returns.actions.reject'), icon: X, variant: 'danger', scope, hidden: cannot(r, 'reject'), busy: busy === `reject:${r.id}`, onSelect: () => act(r, 'reject') },
    { key: 'pickup', label: t('marketplace.returns.actions.pickup'), icon: Truck, scope, hidden: cannot(r, 'pickup'), busy: busy === `pickup:${r.id}`, onSelect: () => act(r, 'pickup') },
    { key: 'pass', label: t('marketplace.returns.actions.pass'), icon: PackageCheck, variant: 'accent', scope, hidden: !canWrite || !OPEN.includes(r.status), busy: busy === `qc_pass:${r.id}`, onSelect: () => act(r, 'qc_pass') },
    { key: 'fail', label: t('marketplace.returns.actions.fail'), icon: PackageX, variant: 'danger', scope, hidden: !canWrite || !OPEN.includes(r.status), busy: busy === `qc_fail:${r.id}`, onSelect: () => act(r, 'qc_fail') },
  ]

  const orderCell = (r: ReturnRow) => (
    <div className="min-w-0">
      <p className="text-foreground">{r.external_order_id ?? '-'}</p>
      {r.order_id && r.order_number && (
        <Link href={ap(`/admin/orders/${r.order_id}/view`)} className="text-xs text-accent-500 hover:underline">
          <Ltr>#{r.order_number}</Ltr>
        </Link>
      )}
    </div>
  )
  const statusCell = (r: ReturnRow) => (
    <div className="flex flex-wrap items-center gap-1">
      <StatusPill status={r.status} map={RETURN_STATUS} />
      {r.decision === 'approve' && r.status === 'initiated' && <Badge tone="green">{t('marketplace.returns.badges.approved')}</Badge>}
    </div>
  )
  const stockCell = (r: ReturnRow) =>
    r.restocked ? (
      <Badge tone="green">{t('marketplace.returns.badges.restocked')}</Badge>
    ) : r.status === 'qc_failed' ? (
      <Badge tone="muted">{t('marketplace.returns.badges.notRestocked')}</Badge>
    ) : (
      <span className="text-foreground-muted">-</span>
    )
  const typeCell = (r: ReturnRow) => <Badge tone={r.return_type === 'rto' ? 'amber' : 'blue'}>{r.return_type === 'rto' ? 'RTO' : t('marketplace.returns.badges.customer')}</Badge>

  const cols: DataCol<ReturnRow>[] = [
    { key: 'return', label: t('marketplace.returns.cols.return'), render: r => <span className="font-medium text-foreground">{r.external_return_id}</span>, sort: r => r.external_return_id },
    { key: 'order', label: t('marketplace.columns.order'), render: orderCell },
    { key: 'type', label: t('marketplace.returns.cols.type'), render: typeCell },
    { key: 'reason', label: t('marketplace.returns.cols.reason'), hideBelow: 'lg', className: 'whitespace-normal', render: r => <span className="line-clamp-2 max-w-[240px] text-foreground-muted">{r.reason || '-'}</span> },
    { key: 'refund', label: t('marketplace.returns.cols.refund'), num: true, hideBelow: 'xl', render: r => money(r.refund_amount == null ? null : Number(r.refund_amount), 2) },
    { key: 'status', label: t('marketplace.columns.status'), render: statusCell },
    { key: 'stock', label: t('marketplace.returns.cols.stock'), render: stockCell },
    { key: 'updated', label: t('marketplace.returns.cols.updated'), hideBelow: 'md', render: r => <span className="text-xs text-foreground-muted">{when(r.updated_at)}</span>, sort: r => r.updated_at },
  ]

  return (
    <div className="space-y-4">
    <ListCards area={`${channel}.returns.kpis`} opener={cardsOpener} unfiltered={scopeView === 'open' ? [t('marketplace.returns.open')] : undefined} className="" />
    <DataTable<ReturnRow>
      rows={rows}
      cols={cols}
      rowKey={r => r.id}
      loading={loading}
      error={error}
      rowActions={rowActions}
      noun={t('marketplace.returns.noun')}
      exportKey={`${channel}.returns`}
      toolbar={
        <>
          <SegmentedControl
            value={scopeView}
            onChange={setScopeView}
            options={[
              { value: 'open', label: t('marketplace.returns.open') },
              { value: 'all', label: t('marketplace.returns.all') },
            ]}
          />
          <AddListCards opener={cardsOpener} />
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
          {r.reason && <p className="mt-2 text-xs text-foreground-muted [overflow-wrap:anywhere]">{r.reason}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {typeCell(r)}
            {stockCell(r)}
          </div>
          <RowActions actions={rowActions(r)} size="sm" className="mt-3" />
        </MobileCard>
      )}
      empty={{ title: scopeView === 'open' ? t('marketplace.returns.noOpen') : t('marketplace.returns.noneYet'), body: t('marketplace.returns.emptyBody', { channel: name }) }}
    />
    <Dialog open={!!checking} onClose={() => setChecking(null)} title={checking ? `${t('marketplace.returnPieces.title')}: ${checking.row.external_return_id}` : ''}>
      {checking && (
        <ReturnPiecesCheck
          key={`${checking.row.id}:${checking.bad}`}
          channel={channel}
          returnId={checking.row.id}
          lines={checking.row.pieces ?? []}
          allBad={checking.bad}
          onDone={() => {
            setChecking(null)
            load()
          }}
        />
      )}
    </Dialog>
    </div>
  )
}
