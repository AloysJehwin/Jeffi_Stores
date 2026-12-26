'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ltrText } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { countryLine, townLine } from '@/lib/site/address-lines'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { TextArea } from '@/components/admin/kit/form'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { Card } from '@/components/admin/kit/layout'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'

interface Address {
  full_name: string
  phone: string
  address_line1: string
  address_line2: string | null
  landmark: string | null
  city: string
  state: string
  postal_code: string
  country?: string | null
}

/** Abroad: what the order paid for delivery and what the new address's zone would charge (null: no zone takes it). */
export interface AddressChangeDelivery {
  paid: number
  charge: number | null
  currency: string
}

export interface AddressChangeRequestView {
  id: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  oldAddress: Address | null
  newAddress: Address
  adminNotes: string | null
  createdAt: string
  reviewedAt: string | null
}

const STATUS_TONE: Record<string, Tone> = { pending: 'amber', approved: 'green', rejected: 'red', cancelled: 'muted' }

const norm = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
const DATE_PARTS: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
}

function AddressCard({ title, address, highlight }: { title: string; address: Address | null; highlight?: boolean }) {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const india = useStoreIsIndia()
  const home = useStoreConfig().region?.country
  return (
    <div
      className={`rounded-lg border p-4 ${highlight ? 'border-accent-500/50 bg-accent-500/5' : 'border-border-default'}`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{title}</p>
      {address ? (
        <div className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">
          <p className="font-semibold text-foreground">{address.full_name}</p>
          <p>
            <bdi>
              {address.address_line1}
              {address.address_line2 ? `, ${address.address_line2}` : ''}
            </bdi>
          </p>
          {address.landmark && <p>{t('orders.addressChange.landmark', { landmark: address.landmark })}</p>}
          <p>
            <bdi>{townLine(address, home)}</bdi>
          </p>
          {!india && address.country && <p>{countryLine(address, locale)}</p>}
          <p>{t('orders.addressChange.phone', { phone: ltrText(address.phone, locale) })}</p>
        </div>
      ) : (
        <p className="text-sm text-foreground-muted">{t('orders.addressChange.notAvailable')}</p>
      )}
    </div>
  )
}

export default function AddressChangeReview({
  orderId,
  requests,
  canWrite: canWriteProp,
  blockReason,
  delivery,
}: {
  orderId: string
  requests: AddressChangeRequestView[]
  canWrite: boolean
  blockReason: string | null
  delivery?: AddressChangeDelivery | null
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const home = useStoreConfig().region?.country
  const fmtDate = (iso: string) => f.date(iso, DATE_PARTS)
  const statusLabels: Record<string, string> = {
    pending: t('orders.addressChange.status.pending'),
    approved: t('orders.addressChange.status.approved'),
    rejected: t('orders.addressChange.status.rejected'),
    cancelled: t('orders.addressChange.status.cancelled'),
  }
  const router = useRouter()
  const canWrite = useCanWrite('orders') && canWriteProp
  const [isProcessing, setIsProcessing] = useState(false)
  const toast = useActionToast()
  const [showRejectForm, setShowRejectForm] = useState(false)
  const [rejectNote, setRejectNote] = useState('')

  const pending = requests.find(r => r.status === 'pending') ?? null
  const history = requests.filter(r => r.status !== 'pending')

  const review = async (action: 'approve' | 'reject') => {
    if (!pending || !canWrite) return
    if (action === 'reject' && !rejectNote.trim()) return
    setIsProcessing(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/address-change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: pending.id,
          action,
          adminNotes: action === 'reject' ? rejectNote.trim() : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('orders.addressChange.failed'))
      toast.success(
        action === 'approve'
          ? india && data.gstSplitChanged
            ? t('orders.addressChange.approvedGst')
            : t('orders.addressChange.approved')
          : t('orders.addressChange.rejected')
      )
      router.refresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setIsProcessing(false)
    }
  }

  if (requests.length === 0) return null

  const stateChanges = !!pending?.oldAddress && norm(pending.oldAddress.state) !== norm(pending.newAddress.state)
  const pinChanges =
    !!pending?.oldAddress && norm(pending.oldAddress.postal_code) !== norm(pending.newAddress.postal_code)

  return (
    <Card
      title={
        <span className={pending ? 'text-amber-600 dark:text-amber-400' : ''}>
          {pending ? t('orders.addressChange.requestTitle') : t('orders.addressChange.changesTitle')}
        </span>
      }
    >
      <div className="space-y-4">

        {pending && (
          <>
            <p className="text-foreground-secondary text-sm">{t('orders.addressChange.intro', { date: fmtDate(pending.createdAt) })}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AddressCard title={t('orders.addressChange.current')} address={pending.oldAddress} />
              <AddressCard title={t('orders.addressChange.requested')} address={pending.newAddress} highlight />
            </div>

            {!india && delivery && (
              <ul className="text-sm text-foreground-secondary list-disc ps-5 space-y-1">
                <li>{t('orders.addressChange.abroad.paid', { amount: f.money(delivery.paid, { currency: delivery.currency }) })}</li>
                <li>
                  {delivery.charge == null
                    ? t('orders.addressChange.abroad.noZone')
                    : t('orders.addressChange.abroad.newCharge', { amount: f.money(delivery.charge, { currency: delivery.currency }) })}
                </li>
                <li>{t('orders.addressChange.abroad.kept')}</li>
              </ul>
            )}

            {india && (stateChanges || pinChanges) && (
              <ul className="text-sm text-foreground-secondary list-disc ps-5 space-y-1">
                {pinChanges && (
                  <li>{t('orders.addressChange.pinChange', { from: pending.oldAddress?.postal_code ?? '', to: pending.newAddress.postal_code })}</li>
                )}
                {stateChanges && (
                  <li>{t('orders.addressChange.stateChange', { from: pending.oldAddress?.state ?? '', to: pending.newAddress.state })}</li>
                )}
              </ul>
            )}

            {blockReason && (
              <p className="text-sm text-red-600 dark:text-red-400">{t('orders.addressChange.blocked', { reason: blockReason })}</p>
            )}

            {!canWrite ? (
              <p className="text-sm text-foreground-muted">{t('orders.addressChange.readOnly')}</p>
            ) : showRejectForm ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('orders.cancelReview.reason')} <span className="text-red-500">*</span>
                  </label>
                  <AIEnrichButton
                    fieldLabel="Reason for rejecting the address change"
                    value={rejectNote}
                    onChange={setRejectNote}
                    scope="orders:write"
                    maxLength={1000}
                    multiline
                    context="Sent to the customer explaining why their delivery address change request was declined. Polite, brief, factual."
                  >
                    <TextArea
                      value={rejectNote}
                      onChange={e => setRejectNote(e.target.value)}
                      rows={3}
                      maxLength={1000}
                      placeholder={t('orders.addressChange.placeholder')}
                      className="resize-none pe-8"
                      disabled={isProcessing}
                    />
                  </AIEnrichButton>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => review('reject')}
                    disabled={isProcessing || !rejectNote.trim()}
                    className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isProcessing ? t('orders.cancelReview.sending') : t('orders.cancelReview.confirmRejection')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRejectForm(false)
                      setRejectNote('')
                    }}
                    disabled={isProcessing}
                    className="control-md border border-border-secondary font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
                  >
                    {tc('actions.back')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {!blockReason && (
                  <button
                    type="button"
                    onClick={() => review('approve')}
                    disabled={isProcessing}
                    className="control-md bg-green-600 font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isProcessing ? t('orders.cancelReview.processing') : t('orders.addressChange.approve')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowRejectForm(true)}
                  disabled={isProcessing}
                  className="control-md border border-border-secondary font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
                >
                  {t('orders.addressChange.reject')}
                </button>
              </div>
            )}
          </>
        )}

        {history.length > 0 && (
          <div className={pending ? 'pt-4 border-t border-border-default' : ''}>
            {pending && (
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">
                {t('orders.addressChange.earlier')}
              </p>
            )}
            <ul className="space-y-2">
              {history.map(r => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-secondary"
                >
                  <span className={badgeCls(STATUS_TONE[r.status])}>
                    {statusLabels[r.status]}
                  </span>
                  <span>
                    <bdi>{townLine(r.newAddress, home)}</bdi>
                  </span>
                  <span className="text-foreground-muted">{fmtDate(r.reviewedAt || r.createdAt)}</span>
                  {r.adminNotes && <span className="w-full text-foreground-muted [overflow-wrap:anywhere]">{t('orders.addressChange.note', { note: r.adminNotes })}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}
