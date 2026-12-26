'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'

interface CustomerActionButtonProps {
  customerId: string
  customerName: string
  isActive: boolean
  isFlagged: boolean
}

export default function CustomerActionButton({
  customerId,
  customerName,
  isActive,
  isFlagged,
}: CustomerActionButtonProps) {
  const t = useTranslations('admin.customers')
  const [confirm, setConfirm] = useState<'deactivate' | 'flag' | 'activate' | null>(null)
  const [flagReason, setFlagReason] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const { showToast } = useToast()
  const router = useRouter()

  async function handleAction(action: 'deactivate' | 'flag' | 'activate') {
    setIsLoading(true)
    try {
      const response = await fetch(`/api/customers/${customerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: flagReason || undefined }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || t('customers.actions.failed'))
      }

      const messages = {
        deactivate: t('customers.actions.deactivated', { name: customerName }),
        flag: t('customers.actions.flagged', { name: customerName }),
        activate: t('customers.actions.reactivated', { name: customerName }),
      }

      showToast(messages[action], 'success')
      setConfirm(null)
      setFlagReason('')
      router.refresh()
    } catch (error: any) {
      showToast(error.message || t('customers.actions.failedRetry'), 'error')
    } finally {
      setIsLoading(false)
    }
  }

  if (confirm === 'flag') {
    return (
      <div className="space-y-3">
        <div>
          <label className="block text-sm font-medium text-foreground-secondary mb-1">{t('customers.actions.flagReason')}</label>
          <input
            type="text"
            value={flagReason}
            onChange={e => setFlagReason(e.target.value)}
            disabled={isLoading}
            placeholder={t('customers.actions.flagPlaceholder')}
            className="w-full px-3 h-control border border-border-default rounded-lg bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-50"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => handleAction('flag')}
            disabled={isLoading}
            className="px-4 h-control bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {isLoading ? t('customers.actions.flagging') : t('customers.actions.confirmFlag')}
          </button>
          <button
            onClick={() => {
              setConfirm(null)
              setFlagReason('')
            }}
            disabled={isLoading}
            className="px-4 h-control text-foreground-secondary hover:text-foreground text-sm font-medium transition-colors"
          >
            {t('customers.actions.cancel')}
          </button>
        </div>
      </div>
    )
  }

  if (confirm === 'deactivate') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => handleAction('deactivate')}
          disabled={isLoading}
          className="px-4 h-control bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {isLoading ? t('customers.actions.deactivating') : t('customers.actions.confirmDeactivate')}
        </button>
        <button
          onClick={() => setConfirm(null)}
          disabled={isLoading}
          className="px-4 h-control text-foreground-secondary hover:text-foreground text-sm font-medium transition-colors"
        >
          {t('customers.actions.cancel')}
        </button>
      </div>
    )
  }

  if (confirm === 'activate') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => handleAction('activate')}
          disabled={isLoading}
          className="px-4 h-control bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {isLoading ? t('customers.actions.reactivating') : t('customers.actions.confirmReactivate')}
        </button>
        <button
          onClick={() => setConfirm(null)}
          disabled={isLoading}
          className="px-4 h-control text-foreground-secondary hover:text-foreground text-sm font-medium transition-colors"
        >
          {t('customers.actions.cancel')}
        </button>
      </div>
    )
  }

  return (
    <RequireWrite scope="customers:write">
      <div className="flex flex-wrap gap-3">
        {(!isActive || isFlagged) && (
          <button
            onClick={() => setConfirm('activate')}
            className="px-4 h-control bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            {t('customers.actions.reactivate')}
          </button>
        )}
        {isActive && !isFlagged && (
          <button
            onClick={() => setConfirm('deactivate')}
            className="px-4 h-control bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            {t('customers.actions.deactivate')}
          </button>
        )}
        {!isFlagged && (
          <button
            onClick={() => setConfirm('flag')}
            className="px-4 h-control bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            {t('customers.actions.flagSuspicious')}
          </button>
        )}
      </div>
    </RequireWrite>
  )
}
