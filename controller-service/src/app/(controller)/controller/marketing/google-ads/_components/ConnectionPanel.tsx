'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LogIn, Loader2 } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { Field, inputCls } from '@/components/admin/google-ads/fields'
import type { EcomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import type { AdsAccountListing } from '@/lib/google-ads/accounts'

export const API = '/api/controller/marketing/google-ads'

// Connecting ecom's account, inline on the page: Google sign-in then the account pick, or an account already linked
// under the platform manager account.
export default function ConnectionPanel({
  status,
  canWrite,
  onStatus,
  error,
}: {
  status: EcomAdsStatus
  canWrite: boolean
  onStatus: (s: EcomAdsStatus) => void
  error?: string | null
}) {
  const t = useTranslations('controller.marketing')
  const [accounts, setAccounts] = useState<AdsAccountListing | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [managerId, setManagerId] = useState('')

  useEffect(() => {
    if (!status.needsAccount || !canWrite) return
    setLoading(true)
    api<AdsAccountListing>(`${API}/accounts`).then(r => {
      setLoading(false)
      if (r.ok) setAccounts(r.data)
      else setMessage(r.data.error ?? null)
    })
  }, [status.needsAccount, canWrite])

  const save = async (key: string, json: Record<string, unknown>) => {
    setBusy(key)
    setMessage(null)
    const r = await api<EcomAdsStatus>(`${API}/connection`, { method: 'POST', json })
    setBusy(null)
    if (r.ok) onStatus(r.data)
    else setMessage(r.data.error ?? null)
  }

  if (!status.env.ready) {
    return (
      <section className="rounded-lg border border-border-default bg-surface p-4 space-y-1">
        <p className="text-sm font-medium text-foreground">{t('googleAds.connect.notConfigured')}</p>
        {status.env.missing.length > 0 && <p className="text-xs text-foreground-muted">{t('googleAds.connect.missing', { keys: status.env.missing.join(', ') })}</p>}
      </section>
    )
  }

  return (
    <section className="rounded-lg border border-border-default bg-surface p-4 space-y-4" aria-label={t('googleAds.connect.title')}>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">{t('googleAds.connect.title')}</h2>
        <p className="text-xs text-foreground-muted">{t('googleAds.connect.intro')}</p>
      </div>
      {(error || message) && <p role="alert" className="text-xs text-red-600">{error || message}</p>}

      {status.needsAccount ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">{t('googleAds.connect.pick')}</p>
          <p className="text-xs text-foreground-muted">{t('googleAds.connect.pickHint')}</p>
          {loading && (
            <p className="flex items-center gap-2 text-xs text-foreground-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('googleAds.connect.loadingAccounts')}
            </p>
          )}
          {accounts && !accounts.accounts.length && <p className="text-xs text-foreground-muted">{t('googleAds.connect.noAccounts')}</p>}
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {accounts?.accounts.map(a => (
              <li key={a.customerId} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 text-sm text-foreground">
                  <span className="font-medium">{a.name || a.customerId}</span>{' '}
                  <span className="text-xs text-foreground-muted">
                    {a.customerId}
                    {a.testAccount ? ` · ${t('googleAds.account.testAccount')}` : ''}
                  </span>
                </span>
                <FormButton
                  type="button"
                  variant="secondary"
                  pending={busy === a.customerId}
                  disabled={!canWrite}
                  onClick={() => save(a.customerId, { method: 'select', customerId: a.customerId, loginCustomerId: a.loginCustomerId })}
                >
                  {t('googleAds.connect.use')}
                </FormButton>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        status.env.oauthClient && (
          <div className="space-y-1">
            <a
              href={`${API}/connect`}
              aria-disabled={!canWrite}
              className={`inline-flex h-control items-center gap-2 rounded-lg bg-accent-500 px-3 text-sm font-semibold text-white hover:bg-accent-600 ${canWrite ? '' : 'pointer-events-none opacity-50'}`}
            >
              <LogIn className="h-4 w-4" /> {t('googleAds.connect.google')}
            </a>
            <p className="text-xs text-foreground-muted">{t('googleAds.connect.googleHint')}</p>
            <p className="text-xs text-foreground-muted break-all">{t('googleAds.connect.redirectHint', { uri: status.redirectUri })}</p>
          </div>
        )
      )}

      {status.env.manager && status.managerId && (
        <div className="space-y-2 border-t border-border-default pt-3">
          <p className="text-sm font-medium text-foreground">{t('googleAds.connect.manager')}</p>
          <p className="text-xs text-foreground-muted">{t('googleAds.connect.managerHint', { manager: status.managerId })}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('googleAds.connect.customerId')} className="w-48">
              <input className={inputCls} value={managerId} inputMode="numeric" placeholder="123-456-7890" onChange={e => setManagerId(e.target.value)} />
            </Field>
            <FormButton
              type="button"
              variant="secondary"
              pending={busy === 'manager'}
              disabled={!canWrite || managerId.replace(/\D/g, '').length !== 10}
              onClick={() => save('manager', { method: 'manager', customerId: managerId })}
            >
              {t('googleAds.connect.link')}
            </FormButton>
          </div>
        </div>
      )}
    </section>
  )
}
