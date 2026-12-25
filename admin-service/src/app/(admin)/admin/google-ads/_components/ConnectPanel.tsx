'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { inputCls, btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { Sk } from '@/components/admin/kit/skeleton'
import { AlertCircle, CheckCircle2, ExternalLink, Link2, Loader2 } from 'lucide-react'
import type { AdsConnectionStatus } from '@/lib/google-ads/connection'
import { formatCid } from '@/lib/google-ads/format'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Tabs } from '@/components/admin/channels/ui'

interface AccountOption {
  customerId: string
  name: string | null
  currency: string | null
  testAccount: boolean
  loginCustomerId: string | null
  managerName: string | null
}

const input = inputCls

type Method = 'google' | 'manual' | 'own' | 'manager' | 'create' | 'platform'

const OWN_EMPTY = { developerToken: '', clientId: '', clientSecret: '', refreshToken: '', customerId: '', loginCustomerId: '' }

/** Shown when the platform side is not ready. */
export function NotConfigured({ status }: { status: AdsConnectionStatus }) {
  const t = useTranslations('admin.marketing')
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-5 max-md:p-4 space-y-3">
      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
        <AlertCircle className="w-5 h-5" />
        <h2 className="font-semibold">{t('googleAds.connect.notConfiguredTitle')}</h2>
      </div>
      <p className="text-xs text-foreground-muted">
        {t.rich('googleAds.connect.redirectUriNote', { code: c => <code dir="ltr" className="break-all">{c}</code>, uri: status.oauth.redirectUri })}
      </p>
      <p className="text-sm text-foreground-secondary">{t('googleAds.connect.orOwn', { tab: t('googleAds.connect.tabs.own') })}</p>
    </div>
  )
}

export default function ConnectPanel({
  status,
  onChanged,
}: {
  status: AdsConnectionStatus
  onChanged: (s: AdsConnectionStatus | null) => void
}) {
  const t = useTranslations('admin.marketing')
  const [method, setMethod] = useState<Method>('google')
  const [accounts, setAccounts] = useState<AccountOption[] | null>(null)
  const [skipped, setSkipped] = useState<{ customerId: string; reason: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toast = useActionToast()
  const [manual, setManual] = useState({ customerId: '', loginCustomerId: '', refreshToken: '' })
  const [own, setOwn] = useState(OWN_EMPTY)
  const [managed, setManaged] = useState('')
  const canWrite = useCanWrite('google_ads')
  const canCreate = useCanWrite('google_ads_campaigns')

  useEffect(() => {
    if (!status.pendingAccount) return
    setBusy(true)
    fetch('/api/admin/google-ads/accounts', { credentials: 'include' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || t('googleAds.connect.listFailed'))
        setAccounts(d.accounts ?? [])
        setSkipped(d.skipped ?? [])
      })
      .catch(e => setError(e.message))
      .finally(() => setBusy(false))
  }, [status.pendingAccount, t])

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/admin/google-ads/connection', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || t('googleAds.connect.connectFailed'))
      if (d.invited) toast.success(d.message)
      else onChanged(d.status ?? null)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Drops the pending sign-in and starts Google's sign-in again with the account chooser.
  async function useAnotherAccount() {
    setBusy(true)
    setError(null)
    const r = await fetch('/api/admin/google-ads/connection', { method: 'DELETE', credentials: 'include' }).catch(() => null)
    if (r && !r.ok) {
      setError((await r.json().catch(() => ({}))).error || t('googleAds.connect.clearFailed'))
      setBusy(false)
      return
    }
    window.location.href = '/api/admin/integrations/google-ads/connect'
  }

  const hasDevToken = status.env.developerToken || !!status.ownCredentials?.developerToken
  const disabled = !hasDevToken || !canWrite
  const tabs: { id: Method; label: string; show: boolean }[] = [
    { id: 'google', label: t('googleAds.connect.tabs.google'), show: true },
    { id: 'manual', label: t('googleAds.connect.tabs.manual'), show: true },
    { id: 'own', label: t('googleAds.connect.tabs.own'), show: true },
    { id: 'manager', label: t('googleAds.connect.tabs.manager'), show: !!status.env.managerId },
    { id: 'create', label: t('googleAds.connect.tabs.create'), show: !!status.env.managerId },
    { id: 'platform', label: t('googleAds.connect.tabs.platform'), show: status.flagship },
  ]

  return (
    <div className="bg-surface-elevated border border-border-default rounded-xl p-5 max-md:p-4 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('googleAds.connect.title')}</h2>
        <p className="text-sm text-foreground-secondary mt-1">{t('googleAds.connect.intro')}</p>
      </div>

      <Tabs tabs={tabs.filter(x => x.show)} value={method} onChange={setMethod} />

      {method === 'google' && (
        <div className="space-y-3">
          {!status.pendingAccount ? (
            <>
              <p className="text-sm text-foreground-secondary">{t('googleAds.connect.googleIntro')}</p>
              <a
                href={disabled || !status.oauth.enabled ? undefined : '/api/admin/integrations/google-ads/connect'}
                aria-disabled={disabled || !status.oauth.enabled}
                className={`${btnPrimary} ${disabled || !status.oauth.enabled ? 'pointer-events-none opacity-50' : ''}`}
              >
                <Link2 className="w-4 h-4" /> {t('googleAds.connect.connectWithGoogle')}
              </a>
              {!status.oauth.enabled && (
                <p className="text-xs text-foreground-muted">
                  {t.rich('googleAds.connect.notSetUp', { code: c => <code dir="ltr" className="break-all">{c}</code>, uri: status.oauth.redirectUri })}
                </p>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-foreground-secondary">{t('googleAds.connect.signedInChoose')}</p>
              {busy && !accounts && (
                <div className="divide-y divide-border-default rounded-lg border border-border-default" aria-busy="true" aria-label={t('googleAds.connect.loadingAccounts')}>
                  {[0, 1].map(i => (
                    <div key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <Sk className="h-3.5 w-48" />
                      <Sk className="h-control w-20 rounded-lg" />
                    </div>
                  ))}
                </div>
              )}
              {accounts && accounts.length === 0 && (
                <p className="text-sm text-foreground-muted">{t('googleAds.connect.noAccounts')}</p>
              )}
              <ul className="divide-y divide-border-default rounded-lg border border-border-default">
                {(accounts ?? []).map(a => (
                  <li key={`${a.loginCustomerId ?? ''}${a.customerId}`} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {a.name || t('googleAds.connect.unnamed')} <span className="text-foreground-muted">{formatCid(a.customerId)}</span>
                      </p>
                      <p className="text-xs text-foreground-muted">
                        {a.currency || ''}
                        {a.testAccount ? ` · ${t('googleAds.connect.testAccount')}` : ''}
                        {a.loginCustomerId ? ` · ${t('googleAds.connect.viaManager', { name: a.managerName || '', id: formatCid(a.loginCustomerId) })}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !canWrite}
                      className={btnGhost}
                      onClick={() => post({ action: 'select', customerId: a.customerId, loginCustomerId: a.loginCustomerId })}
                    >
                      {t('googleAds.connect.useThis')}
                    </button>
                  </li>
                ))}
              </ul>
              {skipped.length > 0 && (
                <details className="text-xs text-foreground-muted">
                  <summary>{t('googleAds.connect.skippedCount', { count: skipped.length })}</summary>
                  <ul className="[overflow-wrap:anywhere] mt-1 space-y-1">
                    {skipped.map(s => (
                      <li key={s.customerId}>
                        {formatCid(s.customerId)}: {s.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {canWrite && (
                <button type="button" disabled={busy} className={`${btnGhost} !h-auto py-1.5 !whitespace-normal sm:!h-control sm:py-0 sm:!whitespace-nowrap max-md:min-h-control`} onClick={useAnotherAccount}>
                  <Link2 className="w-4 h-4" /> {t('googleAds.connect.differentAccount')}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {method === 'manual' && (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={e => {
            e.preventDefault()
            post({ action: 'manual', ...manual, loginCustomerId: manual.loginCustomerId || null })
          }}
        >
          <label className="text-sm space-y-1">
            <span className="block text-foreground-secondary">{t('googleAds.connect.customerId')}</span>
            <input
              className={input}
              placeholder="123-456-7890"
              value={manual.customerId}
              onChange={e => setManual(m => ({ ...m, customerId: e.target.value }))}
            />
          </label>
          <label className="text-sm space-y-1">
            <span className="block text-foreground-secondary">{t('googleAds.connect.managerIdOptional')}</span>
            <input
              className={input}
              placeholder={t('googleAds.connect.managerPlaceholder')}
              value={manual.loginCustomerId}
              onChange={e => setManual(m => ({ ...m, loginCustomerId: e.target.value }))}
            />
          </label>
          <label className="text-sm space-y-1 sm:col-span-2">
            <span className="block text-foreground-secondary">{t('googleAds.connect.refreshTokenPlatform')}</span>
            <input
              className={input}
              type="password"
              autoComplete="off"
              value={manual.refreshToken}
              onChange={e => setManual(m => ({ ...m, refreshToken: e.target.value }))}
            />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={busy || disabled}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.connect.verifySave')}
            </button>
          </div>
        </form>
      )}

      {method === 'own' && (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={e => {
            e.preventDefault()
            post({ action: 'manual', ...own, loginCustomerId: own.loginCustomerId || null })
          }}
        >
          <div className="sm:col-span-2 space-y-1 text-sm text-foreground-secondary">
            <p>{t('googleAds.connect.ownIntro')}</p>
            <ol className="list-decimal ps-5 space-y-0.5 text-xs">
              <li>{t('googleAds.connect.ownStep1')}</li>
              <li>{t('googleAds.connect.ownStep2', { url: 'https://developers.google.com/oauthplayground' })}</li>
              <li>
                {t('googleAds.connect.ownStep3', { adwords: 'https://www.googleapis.com/auth/adwords', datamanager: 'https://www.googleapis.com/auth/datamanager' })}
              </li>
            </ol>
          </div>
          {(
            [
              ['developerToken', t('googleAds.connect.developerToken'), status.env.developerToken ? t('googleAds.connect.leaveBlank') : '', true],
              ['clientId', t('googleAds.connect.clientId'), t('googleAds.connect.clientIdHint', { suffix: '.apps.googleusercontent.com' }), false],
              ['clientSecret', t('googleAds.connect.clientSecret'), '', true],
              ['refreshToken', t('googleAds.connect.refreshTokenOwn'), '', true],
              ['customerId', t('googleAds.connect.customerId'), '123-456-7890', false],
              ['loginCustomerId', t('googleAds.connect.managerIdOptional'), t('googleAds.connect.managerPlaceholder'), false],
            ] as const
          ).map(([k, label, placeholder, secret]) => (
            <label key={k} className="text-sm space-y-1 min-w-0">
              <span className="block text-foreground-secondary">{label}</span>
              <input
                className={input}
                type={secret ? 'password' : 'text'}
                autoComplete="off"
                placeholder={placeholder}
                value={own[k]}
                onChange={e => setOwn(o => ({ ...o, [k]: e.target.value }))}
              />
            </label>
          ))}
          <p className="sm:col-span-2 text-xs text-foreground-muted">{t('googleAds.connect.secretsNote')}</p>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className={btnPrimary}
              disabled={busy || !canWrite || (!status.env.developerToken && !own.developerToken.trim())}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.connect.verifySave')}
            </button>
          </div>
        </form>
      )}

      {method === 'manager' && (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault()
            post({ action: 'manager', customerId: managed, invite: true })
          }}
        >
          <p className="text-sm text-foreground-secondary">{t('googleAds.connect.managerIntro', { id: formatCid(status.env.managerId) })}</p>
          <input
            className={`${input} max-w-xs`}
            placeholder={t('googleAds.connect.customerIdPlaceholder')}
            value={managed}
            onChange={e => setManaged(e.target.value)}
          />
          <div>
            <button type="submit" className={btnPrimary} disabled={busy || disabled}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.connect.linkAccount')}
            </button>
          </div>
        </form>
      )}

      {method === 'create' && (canCreate ? <CreateAccount status={status} onDone={onChanged} /> : (
        <p className="text-sm text-foreground-secondary">{t('googleAds.connect.createProOnly')}</p>
      ))}

      {method === 'platform' && (
        <div className="space-y-2 text-sm text-foreground-secondary">
          <p>{t('googleAds.connect.platformIntro')}</p>
          <ol className="list-decimal ps-5 space-y-1">
            <li>
              {t.rich('googleAds.connect.platformStep1', {
                code: c => <code dir="ltr" className="break-all">{c}</code>,
                email: status.serviceAccountEmail || t('googleAds.connect.platformServiceAccount'),
              })}
            </li>
            <li>
              {status.env.platformCustomerId
                ? t('googleAds.connect.platformStep2Set', { id: formatCid(status.env.platformCustomerId) })
                : t('googleAds.connect.platformStep2Unset')}
            </li>
          </ol>
          <p className="text-xs text-foreground-muted">{t('googleAds.connect.platformNote')}</p>
        </div>
      )}

      {error && (
        <p className="[overflow-wrap:anywhere] text-sm text-red-600 dark:text-red-400 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  )
}

interface Created {
  customerId: string
  name: string
  invitation: { email: string; sent: boolean; error: string | null } | null
  billingUrl: string
  status: AdsConnectionStatus
}

const BILLING_KEY: Record<string, string> = {
  APPROVED: 'approved',
  APPROVED_HELD: 'approvedHeld',
  PENDING: 'pending',
  CANCELLED: 'cancelled',
  NONE: 'none',
}

/** A new account under the platform manager (INR, Asia/Kolkata), then the billing steps the store does in Google Ads. */
function CreateAccount({ status, onDone }: { status: AdsConnectionStatus; onDone: (s: AdsConnectionStatus | null) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  const [billing, setBilling] = useState<string | null>(null)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/admin/google-ads/account', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, inviteEmail: email.trim() || null }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || t('googleAds.connect.createFailed'))
      setCreated(d)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function checkBilling() {
    setBusy(true)
    const r = await fetch('/api/admin/google-ads/billing', { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    const text = BILLING_KEY[d.status] ? t(`googleAds.connect.billing.${BILLING_KEY[d.status]}`) : d.status
    setBilling(r.ok ? text : d.error || t('googleAds.connect.billingFailed'))
  }

  if (created) {
    return (
      <div className="space-y-3 text-sm">
        <p className="flex items-start gap-2 text-green-700 dark:text-green-400">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> {t('googleAds.connect.created', { name: created.name, id: formatCid(created.customerId) })}
        </p>
        {created.invitation?.sent && (
          <p className="text-foreground-secondary">{t('googleAds.connect.invited', { email: created.invitation.email })}</p>
        )}
        {created.invitation && !created.invitation.sent && (
          <p className="text-amber-700 dark:text-amber-400">{t('googleAds.connect.inviteFailed', { email: created.invitation.email, error: created.invitation.error ?? '' })}</p>
        )}
        <div className="rounded-lg border border-border-default p-3 space-y-2">
          <p className="font-medium text-foreground">{t('googleAds.connect.addPayment')}</p>
          <ol className="list-decimal ps-5 space-y-1 text-foreground-secondary">
            <li>{t('googleAds.connect.payStep1', { id: formatCid(created.customerId) })}</li>
            <li>{t('googleAds.connect.payStep2')}</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <a href={created.billingUrl} target="_blank" rel="noreferrer" className={btnGhost}>
              {t('googleAds.connect.billingLink')} <ExternalLink className="w-4 h-4" />
            </a>
            <button type="button" className={btnGhost} disabled={busy} onClick={checkBilling}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.connect.checkBilling')}
            </button>
          </div>
          {billing && <p className="text-xs text-foreground-muted">{billing}</p>}
        </div>
        <button type="button" className={btnPrimary} onClick={() => onDone(created.status)}>
          {tc('actions.continue')}
        </button>
      </div>
    )
  }

  return (
    <form
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault()
        create()
      }}
    >
      <p className="text-sm text-foreground-secondary">{t('googleAds.connect.createIntro', { id: formatCid(status.env.managerId) })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm space-y-1">
          <span className="block text-foreground-secondary">{t('googleAds.connect.accountName')}</span>
          <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder={t('googleAds.connect.storeNamePlaceholder')} />
        </label>
        <label className="text-sm space-y-1">
          <span className="block text-foreground-secondary">{t('googleAds.connect.emailLabel')}</span>
          {/* i18n-ignore: sample address */}
          <input className={input} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@gmail.com" />
        </label>
      </div>
      <button type="submit" className={`${btnPrimary} !h-auto py-1.5 !whitespace-normal sm:!h-control sm:py-0 sm:!whitespace-nowrap max-md:min-h-control`} disabled={busy || !name.trim()}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.connect.createButton')}
      </button>
      {error && (
        <p className="[overflow-wrap:anywhere] text-sm text-red-600 dark:text-red-400 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </form>
  )
}
