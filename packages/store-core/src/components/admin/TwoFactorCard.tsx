'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ap } from '@/lib/shared/admin-path'

interface MfaStatus {
  mfa_enabled: boolean
  mfa_enrolled_at: string | null
  recovery_codes_remaining: number
}

export default function TwoFactorCard() {
  const confirm = useConfirm()
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const [status, setStatus] = useState<MfaStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [newCodes, setNewCodes] = useState<string[] | null>(null)
  const [error, setError] = useState('')

  async function load() {
    try {
      const res = await fetch('/api/admin/mfa/recovery-codes', { credentials: 'include' })
      const data = await res.json()
      if (res.ok) setStatus(data)
    } catch {}
  }

  useEffect(() => {
    load()
  }, [])

  async function regenerate() {
    const ok = await confirm({
      title: t('security.regenerate.title'),
      message: t('security.regenerate.message'),
      variant: 'danger',
      confirmLabel: t('security.regenerate.confirm'),
    })
    if (!ok) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/mfa/recovery-codes', {
        method: 'POST',
        credentials: 'include',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('account.twoFactor.regenerateFailed'))
      setNewCodes(data.recovery_codes || [])
      await load()
    } catch (e: any) {
      setError(e.message || t('account.twoFactor.regenerateFailed'))
    } finally {
      setLoading(false)
    }
  }

  if (!status) {
    return <div className="text-sm text-foreground-muted">{t('account.loading')}</div>
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm text-foreground">
            {status.mfa_enabled
              ? t.rich('account.twoFactor.statusOn', { state: chunks => <span className="font-semibold text-green-600 dark:text-green-400">{chunks}</span> })
              : t.rich('account.twoFactor.statusOff', { state: chunks => <span className="font-semibold text-red-600 dark:text-red-400">{chunks}</span> })}
          </p>
          {status.mfa_enrolled_at && (
            <p className="text-xs text-foreground-muted mt-0.5">
              {t('account.twoFactor.enrolledOn', { date: formatDate(status.mfa_enrolled_at, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone) })}
            </p>
          )}
          <p className="text-xs text-foreground-muted mt-0.5">
            {t.rich('account.twoFactor.remaining', { count: status.recovery_codes_remaining, b: chunks => <span className="font-semibold">{chunks}</span> })}
          </p>
        </div>
        {status.mfa_enabled && (
          <button
            type="button"
            onClick={regenerate}
            disabled={loading}
            className="text-sm bg-surface-secondary hover:bg-surface-elevated border border-border-default text-foreground-secondary rounded-lg px-3 h-control-sm whitespace-nowrap disabled:opacity-50"
          >
            {loading ? t('account.twoFactor.generating') : t('account.twoFactor.regenerate')}
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg p-3 text-sm">
          {error}
        </div>
      )}

      {newCodes && newCodes.length > 0 && (
        <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 space-y-2">
          <p className="text-sm font-semibold text-yellow-900 dark:text-yellow-200">
            {t('security.codes.save')}
          </p>
          <div className="grid grid-cols-2 gap-2 font-mono text-sm bg-white dark:bg-black/40 p-3 rounded">
            {newCodes.map(c => (
              <div key={c}>{c}</div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(newCodes.join('\n'))}
            className="text-xs text-accent-600 dark:text-accent-400 hover:underline"
          >
            {t('security.codes.copyAll')}
          </button>
        </div>
      )}

      {!status.mfa_enabled && (
        <p className="text-xs text-foreground-muted">
          {t('account.twoFactor.required')}
        </p>
      )}

      <a href={ap('/admin/settings?tab=security')} className="inline-block text-xs text-accent-600 dark:text-accent-400 hover:underline max-md:relative max-md:hit-44">
        {t('account.twoFactor.manage')}
      </a>
    </div>
  )
}
