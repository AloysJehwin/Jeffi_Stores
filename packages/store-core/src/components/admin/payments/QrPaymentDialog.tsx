'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { Dialog, FormButton } from '@/components/admin/kit'

export type QrIntentKind = 'invoice' | 'quotation_convert' | 'invoice_draft_finalise' | 'cash_sale'

export interface QrIntent {
  intentId: string
  qrImageUrl: string
  /** Rupees. */
  amount: number
  expiresAt: string
}

export interface QrResult {
  resultRef?: string | null
  resultUrl?: string | null
}

type IntentStatus = 'pending' | 'paid' | 'finalised' | 'expired' | 'cancelled' | 'failed'

const POLL_MS = 2500
const BASE = '/api/admin/payments/qr-intents'

/** POST qr-intents with the same payload the create call would send; throws a readable message on failure. */
export async function createQrIntent(
  kind: QrIntentKind,
  payload: Record<string, unknown>,
  fallback = 'Could not generate the payment QR',
): Promise<QrIntent> {
  const res = await fetch(BASE, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, payload }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || data?.message || fallback)
  return data as QrIntent
}

function remaining(expiresAt: string) {
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export default function QrPaymentDialog({
  intent,
  onClose,
  onDone,
  onNewQr,
}: {
  intent: QrIntent | null
  onClose: () => void
  onDone: (result: QrResult) => void
  onNewQr?: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const sign = currencySymbol(useStoreConfig().region?.currency ?? DEFAULT_CURRENCY)
  const [status, setStatus] = useState<IntentStatus>('pending')
  const [error, setError] = useState('')
  const [secs, setSecs] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const doneFor = useRef<string | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const id = intent?.intentId
  const expiresAt = intent?.expiresAt

  useEffect(() => {
    setStatus('pending')
    setError('')
    setCancelling(false)
    doneFor.current = null
  }, [id])

  useEffect(() => {
    if (!expiresAt) return
    setSecs(remaining(expiresAt))
    const timer = setInterval(() => setSecs(remaining(expiresAt)), 1000)
    return () => clearInterval(timer)
  }, [expiresAt])

  const terminal = status === 'finalised' || status === 'failed' || status === 'expired' || status === 'cancelled'

  useEffect(() => {
    if (!id || terminal) return
    let stop = false
    const tick = async () => {
      try {
        const res = await fetch(`${BASE}/${id}`, { credentials: 'include' })
        const data = await res.json().catch(() => ({}))
        if (stop || !res.ok) return
        const next = data.status as IntentStatus
        if (next === 'failed') setError(data.error || '')
        if (next === 'finalised' && doneFor.current !== id) {
          doneFor.current = id
          onDoneRef.current({ resultRef: data.resultRef, resultUrl: data.resultUrl })
        }
        if (next) setStatus(next)
      } catch {}
    }
    const timer = setInterval(tick, POLL_MS)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [id, terminal])

  async function cancel() {
    if (!id) return
    setCancelling(true)
    try {
      await fetch(`${BASE}/${id}/cancel`, { method: 'POST', credentials: 'include' })
    } catch {}
    onClose()
  }

  if (!intent) return null

  const finalising = status === 'paid' || status === 'finalised'

  return (
    <Dialog open onClose={onClose} title={t('qrPayment.title')} size="sm" zIndex="z-[500]" dismissible={false} hideClose>
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="text-2xl font-bold tabular-nums text-foreground">{sign}{f.number(intent.amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        {(status === 'pending' || status === 'expired') && (
          <img
            src={intent.qrImageUrl}
            alt={t('qrPayment.imageAlt')}
            className={`w-full max-w-[240px] rounded-lg border border-border-default ${status === 'expired' ? 'opacity-30' : ''}`}
          />
        )}
        {status === 'pending' && (
          <>
            <p className="text-sm text-foreground-secondary" role="status">{t('qrPayment.waiting')}</p>
            <p className="text-xs tabular-nums text-foreground-muted">{secs > 0 ? t('qrPayment.expiresIn', { time: clock(secs) }) : t('qrPayment.expiring')}</p>
          </>
        )}
        {finalising && <p className="text-sm font-medium text-foreground" role="status">{t('qrPayment.paidCreating')}</p>}
        {status === 'failed' && (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t('qrPayment.paidFailed', { error: error || t('qrPayment.unknownError') })}</p>
        )}
        {status === 'expired' && <p className="text-sm text-foreground-secondary" role="status">{t('qrPayment.expired')}</p>}
        {status === 'cancelled' && <p className="text-sm text-foreground-secondary" role="status">{t('qrPayment.cancelled')}</p>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        {status === 'pending' && (
          <FormButton type="button" variant="secondary" disabled={cancelling} onClick={cancel}>
            {tc('actions.cancel')}
          </FormButton>
        )}
        {status === 'expired' && onNewQr && (
          <FormButton type="button" onClick={onNewQr}>
            {t('qrPayment.newQr')}
          </FormButton>
        )}
        {(status === 'expired' || status === 'failed' || status === 'cancelled') && (
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.close')}
          </FormButton>
        )}
      </div>
    </Dialog>
  )
}
