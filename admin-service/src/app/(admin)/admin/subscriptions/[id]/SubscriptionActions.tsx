'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'

type Action = 'cancel_now' | 'cancel_at_end' | 'pause' | 'resume' | 'sync'

const CONFIRM: Partial<Record<Action, { key: string; danger?: boolean }>> = {
  cancel_now: { key: 'cancelNow', danger: true },
  cancel_at_end: { key: 'cancelAtEnd', danger: true },
  pause: { key: 'pause' },
  resume: { key: 'resume' },
}

export default function SubscriptionActions({
  id,
  status,
  cancelAtCycleEnd,
  autopay = false,
}: {
  id: string
  status: string
  cancelAtCycleEnd: boolean
  /** PhonePe Autopay: a halted subscription can be retried on the same mandate. */
  autopay?: boolean
}) {
  const [busy, setBusy] = useState<Action | null>(null)
  const router = useRouter()
  const toast = useActionToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('subscriptions:write')
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  if (!canWrite) return null

  const live = ['active', 'authenticated', 'pending', 'halted', 'paused'].includes(status)
  const secondary = 'border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'
  const buttons: { action: Action; label: string; show: boolean; cls: string }[] = [
    { action: 'sync', label: autopay ? t('subscriptions.actions.syncPhonePe') : t('subscriptions.actions.syncRazorpay'), show: true, cls: secondary },
    { action: 'pause', label: t('subscriptions.actions.pause'), show: status === 'active', cls: secondary },
    { action: 'resume', label: status === 'halted' ? t('subscriptions.actions.retryPayment') : t('subscriptions.actions.resume'), show: status === 'paused' || (autopay && status === 'halted'), cls: secondary },
    {
      action: 'cancel_at_end',
      label: t('subscriptions.actions.cancelAtEnd'),
      show: live && !cancelAtCycleEnd,
      cls: 'border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10',
    },
    { action: 'cancel_now', label: t('subscriptions.actions.cancelNow'), show: live, cls: 'bg-red-600 text-white hover:bg-red-700' },
  ]

  const run = async (action: Action) => {
    const c = CONFIRM[action]
    if (c) {
      // i18n-keys: admin.commerce.subscriptions.confirm.*
      const ok = await confirm({
        title: t(`subscriptions.confirm.${c.key}.title`),
        message: t(`subscriptions.confirm.${c.key}.message`),
        confirmLabel: t(`subscriptions.confirm.${c.key}.label`),
        cancelLabel: tc('actions.back'),
        variant: c.danger ? 'danger' : undefined,
      })
      if (!ok) return
    }
    setBusy(action)
    const res = await fetch(`/api/admin/subscriptions/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return toast.error(data.error || t('subscriptions.actions.failed'))
    toast.success(t('subscriptions.actions.updated'))
    router.refresh()
  }

  // contents: the buttons join the header's action corner, which wraps them.
  return (
    <div className="contents">
      {buttons
        .filter(b => b.show)
        .map(b => (
          <button
            key={b.action}
            onClick={() => run(b.action)}
            disabled={busy !== null}
            className={`control-md font-medium disabled:opacity-50 ${b.cls}`}
          >
            {busy === b.action ? t('subscriptions.actions.working') : b.label}
          </button>
        ))}
    </div>
  )
}
