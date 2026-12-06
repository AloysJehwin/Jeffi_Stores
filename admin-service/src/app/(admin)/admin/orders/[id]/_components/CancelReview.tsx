'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import AIEnrichButton from '@/components/admin/AIEnrichButton'

export default function CancelReview({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const router = useRouter()
  const canWrite = useCanWrite('reviews:write')
  const toast = useActionToast()
  const [isProcessing, setIsProcessing] = useState(false)
  const [showRejectForm, setShowRejectForm] = useState(false)
  const [rejectNote, setRejectNote] = useState('')

  const handleReview = async (action: 'approve' | 'reject') => {
    if (action === 'reject' && !rejectNote.trim()) return
    setIsProcessing(true)

    try {
      const response = await fetch(`/api/orders/${orderId}/cancel-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note: action === 'reject' ? rejectNote.trim() : undefined }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || t('orders.cancelReview.failed'))
      }

      toast.success(
        action === 'approve' ? t('orders.cancelReview.approved') : t('orders.cancelReview.rejected')
      )

      setTimeout(() => router.refresh(), 1500)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setIsProcessing(false)
    }
  }

  if (!canWrite) return null

  return (
    <div>
      <p className="mb-4 text-sm text-foreground-secondary">{t('orders.cancelReview.intro')}</p>

      {showRejectForm ? (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
              {t('orders.cancelReview.reason')} <span className="text-red-500">*</span>
            </label>
            <AIEnrichButton
              fieldLabel="Reason for rejecting the cancellation"
              value={rejectNote}
              onChange={setRejectNote}
              scope="reviews:write"
              multiline
              context="Sent to the customer explaining why their order cancellation request was declined. Polite, brief, factual."
            >
              <TextArea
                value={rejectNote}
                onChange={e => setRejectNote(e.target.value)}
                rows={3}
                placeholder={t('orders.cancelReview.placeholder')}
                className="resize-none pr-8"
                disabled={isProcessing}
              />
            </AIEnrichButton>
          </div>
          <div className="flex flex-wrap gap-2">
            <FormButton type="button" onClick={() => handleReview('reject')} disabled={!rejectNote.trim()} pending={isProcessing} pendingLabel={t('orders.cancelReview.sending')}>
              {t('orders.cancelReview.confirmRejection')}
            </FormButton>
            <FormButton
              type="button"
              variant="secondary"
              onClick={() => {
                setShowRejectForm(false)
                setRejectNote('')
              }}
              disabled={isProcessing}
            >
              {tc('actions.back')}
            </FormButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <FormButton type="button" onClick={() => handleReview('approve')} pending={isProcessing} pendingLabel={t('orders.cancelReview.processing')} className="bg-red-600 hover:bg-red-700">
            {t('orders.cancelReview.approve')}
          </FormButton>
          <FormButton type="button" variant="secondary" onClick={() => setShowRejectForm(true)} disabled={isProcessing}>
            {t('orders.cancelReview.reject')}
          </FormButton>
        </div>
      )}
    </div>
  )
}
