'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Badge, Card } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'

/** A UTR the customer submitted for this order: approve it against the bank statement (marks the order paid) or reject it. */
export default function UpiConfirmationCard({ intentId, utr, submittedAt, amountPaise }: { intentId: string; utr: string | null; submittedAt: string | null; amountPaise: number }) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const inr = (paise: number) => `₹${f.number(paise / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const router = useRouter()
  const toast = useActionToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('financial:write')
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)

  async function decide(action: 'approve' | 'reject') {
    const ok = await confirm({
      title: action === 'approve' ? t('orders.upi.approveTitle') : t('orders.upi.rejectTitle'),
      message:
        action !== 'approve'
          ? t('orders.upi.rejectMessage')
          : utr
            ? t('orders.upi.approveMessageUtr', { amount: inr(amountPaise), utr })
            : t('orders.upi.approveMessage', { amount: inr(amountPaise) }),
      confirmLabel: action === 'approve' ? t('orders.upi.approve') : t('orders.upi.reject'),
      variant: action === 'reject' ? 'danger' : 'default',
    })
    if (!ok) return
    setBusy(action)
    try {
      const res = await fetch(`/api/admin/payments/upi/${encodeURIComponent(intentId)}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('orders.upi.updateFailed'))
      toast.success(action === 'approve' ? t('orders.upi.approved', { amount: inr(amountPaise) }) : t('orders.upi.rejected'))
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('orders.upi.updateFailed'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card
      title={t('orders.upi.title')}
      action={<Badge tone="amber">{t('orders.upi.awaiting')}</Badge>}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
          <p className="text-foreground">
            {t.rich(utr ? 'orders.upi.paidUtr' : 'orders.upi.paid', {
              amount: inr(amountPaise),
              utr: utr ?? '',
              b: chunks => <span className="font-semibold">{chunks}</span>,
              mono: chunks => <span className="font-mono font-medium">{chunks}</span>,
            })}
          </p>
          <p className="mt-1 text-xs text-foreground-muted">
            {submittedAt ? `${t('orders.upi.submitted', { date: f.date(submittedAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })} ` : ''}
            {t('orders.upi.matchNote')}
          </p>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <button type="button" onClick={() => decide('reject')} disabled={!!busy} className="control-md border border-red-500/40 text-red-600 hover:bg-red-500/10 disabled:opacity-60 dark:text-red-400">
              <X className="h-4 w-4" /> {busy === 'reject' ? t('orders.upi.rejecting') : t('orders.upi.reject')}
            </button>
            <button type="button" onClick={() => decide('approve')} disabled={!!busy} className="control-md bg-accent-500 text-white hover:bg-accent-600 disabled:opacity-60">
              <Check className="h-4 w-4" /> {busy === 'approve' ? t('orders.upi.approving') : t('orders.upi.approve')}
            </button>
          </div>
        )}
      </div>
    </Card>
  )
}
