'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Check, FileText, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ActionButton, Badge, CopyValue, Dialog, fetchJson, fieldInputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import type { PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { sameAmount } from '@/lib/payments/bank-transfer/match'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Ltr from '@/components/ui/Ltr'

type CheckResult = 'match' | 'mismatch' | 'not_found'

/** One row of GET /api/admin/payments/bank-transfer. */
export interface ProofRow {
  id: string
  order_id: string
  order_number: string
  status: 'pending' | 'approved' | 'rejected'
  utr: string
  amount: string
  paid_on: string
  total_amount: string
  customer_name: string | null
  customer_email: string | null
  files: { name: string; mime: string; size: number; url: string | null }[]
  ocr_status: 'pending' | 'done' | 'failed'
  ocr_fields: { utr: string | null; amount: number | null; date: string | null; account: string | null } | null
  checks: { utr: CheckResult; amount: CheckResult; date: CheckResult; payee: CheckResult; typedAmount: CheckResult } | null
  reject_reason: string | null
  created_at: string
  utr_also_on: string | null
  /** Set when the customer paid with one of the store's manual methods (PayPal, Wise…); utr is then their reference. */
  method?: PublicManualMethod | null
}

const CHECK: Record<CheckResult, { key: string; tone: Tone }> = {
  match: { key: 'match', tone: 'green' },
  mismatch: { key: 'mismatch', tone: 'red' },
  not_found: { key: 'notFound', tone: 'muted' },
}
const STATUS_TONE: Record<ProofRow['status'], Tone> = { pending: 'amber', approved: 'green', rejected: 'red' }

/** A transfer proof beside what its receipt says, with Approve and Reject while it waits. */
export default function BankProofReview({ proof, account, onDecided, showOrder = true, decideScope = 'financial:write' }: { proof: ProofRow; account: string | null; onDecided: () => void; showOrder?: boolean; decideScope?: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const toast = useActionToast()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const total = f.money(Number(proof.total_amount))
  // The receipt reader knows UPI and NEFT receipts only: abroad the card lists what to check, without its reading.
  const india = useStoreIsIndia()
  const read = india && proof.ocr_status === 'done' ? proof.ocr_fields : null
  const manual = proof.method ?? null
  // While it waits, against what the order costs now: it may have changed since the customer sent this.
  const differs = proof.status === 'pending' ? !sameAmount(Number(proof.amount), Number(proof.total_amount)) : proof.checks?.typedAmount === 'mismatch'

  async function decide(action: 'approve' | 'reject') {
    setBusy(true)
    try {
      await fetchJson(`/api/admin/payments/bank-transfer/${encodeURIComponent(proof.id)}/decide`, undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'reject' ? { action, reason: reason.trim() } : { action }),
      })
      toast.success(action === 'approve' ? t('financial.bankProofs.approved', { amount: total }) : t('financial.bankProofs.rejected'))
      setRejecting(false)
      onDecided()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('financial.bankProofs.updateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const rows: { key: 'utr' | 'amount' | 'date' | 'payee'; label?: string; expected: string; seen: string | null }[] = [
    { key: 'utr', label: manual ? t('manualPay.reference') : undefined, expected: proof.utr || '-', seen: read?.utr ?? null },
    { key: 'amount', expected: total, seen: read?.amount != null ? f.money(read.amount) : null },
    { key: 'date', label: manual ? t('manualPay.paidOn') : undefined, expected: f.date(proof.paid_on), seen: read?.date ? f.date(read.date) : null },
    { key: 'payee', expected: (manual ? manual.payee.account || manual.link : account) || '-', seen: read?.account ?? null },
  ]

  return (
    <div className="rounded-lg border border-border-default p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
          {showOrder && (
            <>
              <Link href={ap(`/admin/orders/${proof.order_id}`)} className="font-medium text-accent-500 hover:underline">
                #{proof.order_number}
              </Link>
              <span className="block text-foreground">{proof.customer_name ?? '-'}</span>
              {proof.customer_email && <span className="block text-xs text-foreground-muted"><Ltr>{proof.customer_email}</Ltr></span>}
            </>
          )}
          <span className="block text-xs text-foreground-muted">
            {t('financial.bankProofs.submitted', { date: f.date(proof.created_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="font-semibold tabular-nums text-foreground">{total}</span>
          {manual && <Badge tone="blue">{manual.name}</Badge>}
          {/* i18n-keys: admin.commerce.financial.bankProofs.status.* */}
          <Badge tone={STATUS_TONE[proof.status]}>{t(`financial.bankProofs.status.${proof.status}`)}</Badge>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="table-stack w-full text-start text-sm">
          <thead className="text-xs text-foreground-muted">
            <tr>
              <th className="py-1 pe-3 font-medium">{t('financial.bankProofs.field')}</th>
              <th className="py-1 pe-3 font-medium">{t('financial.bankProofs.expected')}</th>
              {india && <th className="py-1 pe-3 font-medium">{t('financial.bankProofs.onReceipt')}</th>}
              {india && <th className="py-1 font-medium">{t('financial.bankProofs.result')}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map(r => {
              const check = read && proof.checks ? CHECK[proof.checks[r.key]] : null
              return (
                <tr key={r.key} className="align-top max-md:py-1.5">
                  {/* i18n-keys: admin.commerce.financial.bankProofs.fields.* */}
                  <td className="py-1.5 pe-3 text-foreground-secondary max-md:font-medium max-md:text-foreground">{r.label ?? t(`financial.bankProofs.fields.${r.key}`)}</td>
                  <td data-label={t('financial.bankProofs.expected')} className="py-1.5 pe-3 text-foreground [overflow-wrap:anywhere]">
                    {r.expected}
                    {r.key === 'utr' && proof.utr && <CopyValue value={proof.utr} label={manual ? t('manualPay.copyReference') : t('financial.upi.copyUtr')} />}
                  </td>
                  {india && <td data-label={t('financial.bankProofs.onReceipt')} className="py-1.5 pe-3 text-foreground [overflow-wrap:anywhere]">{r.seen ?? '-'}</td>}
                  {/* i18n-keys: admin.commerce.financial.bankProofs.check.* */}
                  {india && <td data-label={t('financial.bankProofs.result')} className="py-1.5">{check ? <Badge tone={check.tone}>{t(`financial.bankProofs.check.${check.key}`)}</Badge> : '-'}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {india && proof.ocr_status !== 'done' && proof.files.length > 0 && (
        <p className="mt-2 text-xs text-foreground-muted">{proof.ocr_status === 'pending' ? t('financial.bankProofs.reading') : t('financial.bankProofs.unreadable')}</p>
      )}
      {differs && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('financial.bankProofs.typedDiffers', { amount: f.money(Number(proof.amount)), total })}
        </p>
      )}
      {proof.utr_also_on && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('financial.bankProofs.utrReused', { orders: proof.utr_also_on })}
        </p>
      )}

      {proof.files.length === 0 && <p className="mt-2 text-xs text-foreground-muted">{t('manualPay.noFiles')}</p>}
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('financial.bankProofs.files')}>
        {proof.files.map((file, i) => (
          <li key={`${file.name}-${i}`} className="min-w-0 max-w-full">
            {file.url ? (
              <a href={file.url} target="_blank" rel="noreferrer" title={file.name} className="control-md max-w-full border border-border-default text-foreground hover:bg-surface-secondary">
                <FileText className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate" title={file.name}>{file.name}</span>
              </a>
            ) : (
              <span className="control-md border border-border-default text-foreground-muted">{t('financial.bankProofs.fileGone')}</span>
            )}
          </li>
        ))}
      </ul>

      {proof.status === 'rejected' && proof.reject_reason && (
        <p className="mt-3 text-sm text-foreground-secondary [overflow-wrap:anywhere]">{t('financial.bankProofs.reasonShown', { reason: proof.reject_reason })}</p>
      )}

      {proof.status === 'pending' && (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <ActionButton action={{ label: t('financial.bankProofs.reject'), icon: X, danger: true, scope: decideScope, onClick: () => setRejecting(true) }} />
          <ActionButton
            variant="primary"
            action={{
              label: t('financial.bankProofs.approve'),
              icon: Check,
              scope: decideScope,
              confirm: {
                title: manual ? t('manualPay.approveTitle', { method: manual.name }) : t('financial.bankProofs.approveTitle'),
                message: manual
                  ? t('manualPay.approveMessage', { amount: total, method: manual.name, reference: proof.utr || '-' })
                  : t('financial.bankProofs.approveMessage', { amount: total, utr: proof.utr }),
                confirmLabel: t('financial.bankProofs.approve'),
              },
              onClick: () => decide('approve'),
            }}
          />
        </div>
      )}

      <Dialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={t('financial.bankProofs.rejectTitle')}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setRejecting(false)} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {tc('actions.cancel')}
            </button>
            <button type="button" onClick={() => decide('reject')} disabled={busy || !reason.trim()} title={reason.trim() ? undefined : t('financial.bankProofs.reasonLabel')} className="control-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-60">
              {t('financial.bankProofs.reject')}
            </button>
          </>
        }
      >
        <label className="block text-sm font-medium text-foreground-secondary">
          <span className="block">{t('financial.bankProofs.reasonLabel')}</span>
          <textarea
            value={reason}
            onChange={e => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            autoFocus
            className={`mt-1 ${fieldInputCls}`}
          />
        </label>
      </Dialog>
    </div>
  )
}
