'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { assignableScopes, roleMayHold } from '@/lib/auth/scopes'
import ScopeGrid from '@/components/admin/ScopeGrid'
import ScopePresets from '@/components/admin/ScopePresets'
import { FormFooter } from '@/components/admin/kit/form'
import Ltr from '@/components/ui/Ltr'

export default function CreateAdminForm({
  onCreated,
  allowedScopeKeys,
}: {
  onCreated?: () => void
  allowedScopeKeys?: string[]
}) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const region = useStoreConfig().region
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [certInfo, setCertInfo] = useState<{
    p12Password: string | null
    email: string
    fullName: string
    serialNumber: string
    expiresAt: string
    emailSent: boolean
    portalInvite: boolean
    portalUrl: string
  } | null>(null)

  const [form, setForm] = useState({
    email: '',
    first_name: '',
    last_name: '',
    role: 'admin',
    scopes: [] as string[],
  })

  // Only what the chosen role may hold (roleMayHold): Staff never sees Manager scopes.
  const grantable = (allowedScopeKeys ?? assignableScopes(false).map(s => s.key)).filter(k => roleMayHold(form.role, k))

  function toggleScope(scope: string) {
    setForm(prev => ({
      ...prev,
      scopes: prev.scopes.includes(scope) ? prev.scopes.filter(s => s !== scope) : [...prev.scopes, scope],
    }))
  }

  function selectAllScopes() {
    setForm(prev => ({
      ...prev,
      scopes: grantable,
    }))
  }

  function clearAllScopes() {
    setForm(prev => ({ ...prev, scopes: [] }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || t('team.create.failed'))
        return
      }

      if (data.certificate?.p12Base64) {
        const binary = atob(data.certificate.p12Base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i)
        }
        const blob = new Blob([bytes], { type: 'application/x-pkcs12' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${form.email}-admin-cert.p12`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      }

      setCertInfo({
        p12Password: data.certificate?.p12Password ?? null,
        email: form.email,
        fullName: `${form.first_name} ${form.last_name}`.trim(),
        serialNumber: data.certificate?.serialNumber,
        expiresAt: data.certificate?.expiresAt,
        emailSent: data.emailSent === true,
        portalInvite: data.portalInvite === true,
        portalUrl: data.portalUrl || '',
      })

      setForm({
        email: '',
        first_name: '',
        last_name: '',
        role: 'admin',
        scopes: [],
      })

      onCreated?.()
    } catch (err) {
      setError(t('team.create.networkError'))
    } finally {
      setLoading(false)
    }
  }

  if (certInfo) {
    return (
      <div className="bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg p-4 sm:p-6">
        <h3 className="text-lg font-bold text-green-800 dark:text-green-300 mb-4">{t('team.create.success')}</h3>
        <div className="space-y-3">
          <div>
            <p className="text-sm text-green-700 dark:text-green-400">{t('team.create.admin')}</p>
            <p className="font-mono font-bold text-green-900 dark:text-green-200 [overflow-wrap:anywhere]">
              {certInfo.fullName || certInfo.email}
            </p>
            <p className="text-xs text-green-700 dark:text-green-400 [overflow-wrap:anywhere]"><Ltr>{certInfo.email}</Ltr></p>
          </div>
          {certInfo.p12Password && (
            <div>
              <p className="text-sm text-green-700 dark:text-green-400">{t('team.create.password')}</p>
              <p className="font-mono font-bold text-green-900 dark:text-green-200 bg-green-100 dark:bg-green-800/50 px-3 py-2 rounded select-all break-all">
                {certInfo.p12Password}
              </p>
            </div>
          )}
          {certInfo.serialNumber && (
            <div>
              <p className="text-sm text-green-700 dark:text-green-400">{t('team.create.serial')}</p>
              <p className="font-mono text-xs text-green-800 dark:text-green-300 break-all">{certInfo.serialNumber}</p>
            </div>
          )}
          {certInfo.expiresAt && (
            <div>
              <p className="text-sm text-green-700 dark:text-green-400">{t('team.create.expires')}</p>
              <p className="text-green-800 dark:text-green-300">
                {formatDate(certInfo.expiresAt, locale, { day: 'numeric', month: 'numeric', year: 'numeric' }, region?.timeZone, region?.country)}
              </p>
            </div>
          )}
        </div>
        {certInfo.portalInvite ? (
          <p className="text-sm text-green-800 dark:text-green-300 bg-green-100 dark:bg-green-800/40 px-3 py-2 rounded mt-4">
            {t.rich('team.create.invited', {
              url: certInfo.portalUrl.replace('https://', ''),
              link: chunks => <a href={certInfo.portalUrl} className="underline font-medium" target="_blank" rel="noreferrer">{chunks}</a>,
            })}
          </p>
        ) : (
          <p className="text-sm text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 px-3 py-2 rounded mt-4">
            {certInfo.portalUrl
              ? t.rich('team.create.downloadedPortal', {
                  url: certInfo.portalUrl.replace('https://', ''),
                  link: chunks => <a href={certInfo.portalUrl} className="underline font-medium" target="_blank" rel="noreferrer">{chunks}</a>,
                })
              : t('team.create.downloaded')}
          </p>
        )}
        {!certInfo.emailSent && (
          <div className="flex items-start gap-2 mt-3 px-3 py-2.5 rounded bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
            <svg className="w-4 h-4 text-red-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <p className="text-xs text-red-700 dark:text-red-300">
              {t.rich('team.create.emailFailed', { strong: chunks => <strong>{chunks}</strong> })}
            </p>
          </div>
        )}
        {certInfo.emailSent && (
          <p className="text-xs text-green-700 dark:text-green-400 mt-2">
            {t('team.create.emailed')}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setCertInfo(null)
            setIsOpen(false)
          }}
          className="mt-4 bg-green-600 hover:bg-green-700 text-white px-4 h-control rounded-lg text-sm font-medium"
        >
          {t('team.create.done')}
        </button>
      </div>
    )
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="bg-accent-500 hover:bg-accent-600 text-white px-4 h-control inline-flex items-center rounded-lg text-sm font-semibold whitespace-nowrap transition-colors"
      >
        {t('team.create.open')}
      </button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div>
          <label htmlFor="admin-first-name" className="block text-sm font-medium text-foreground-secondary mb-1">
            {t('team.create.firstName')}
          </label>
          <input
            id="admin-first-name"
            type="text"
            required
            value={form.first_name}
            onChange={e => setForm(prev => ({ ...prev, first_name: e.target.value }))}
            className="w-full border border-border-secondary rounded-lg px-3 h-control text-sm bg-surface text-foreground placeholder:text-foreground-muted focus:ring-accent-500 focus:border-accent-500"
          />
        </div>
        <div>
          <label htmlFor="admin-last-name" className="block text-sm font-medium text-foreground-secondary mb-1">
            {t('team.create.lastName')}
          </label>
          <input
            id="admin-last-name"
            type="text"
            required
            value={form.last_name}
            onChange={e => setForm(prev => ({ ...prev, last_name: e.target.value }))}
            className="w-full border border-border-secondary rounded-lg px-3 h-control text-sm bg-surface text-foreground placeholder:text-foreground-muted focus:ring-accent-500 focus:border-accent-500"
          />
        </div>
        <div>
          <label htmlFor="admin-email" className="block text-sm font-medium text-foreground-secondary mb-1">
            {t('team.create.email')}
          </label>
          <input
            id="admin-email"
            type="email"
            required
            value={form.email}
            onChange={e => setForm(prev => ({ ...prev, email: e.target.value }))}
            className="w-full border border-border-secondary rounded-lg px-3 h-control text-sm bg-surface text-foreground placeholder:text-foreground-muted focus:ring-accent-500 focus:border-accent-500"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground-secondary mb-1">{t('team.create.role')}</label>
          <div className="flex gap-2">
            {(['admin', 'moderator'] as const).map(r => (
              <button
                key={r}
                type="button"
                onClick={() => setForm(prev => ({ ...prev, role: r, scopes: prev.scopes.filter(s => roleMayHold(r, s)) }))}
                className={`flex-1 px-3 h-control rounded-lg border text-sm font-medium transition-colors ${
                  form.role === r
                    ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400'
                    : 'border-border-default bg-surface text-foreground hover:bg-surface-secondary'
                }`}
              >
                {/* i18n-keys: admin.core.team.roles.* */}
                <span className="capitalize">{t(`team.roles.${r}`)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-foreground-secondary mb-2">{t('team.create.scopes')}</label>
        <ScopePresets onApply={scopes => setForm(prev => ({ ...prev, scopes }))} allowedKeys={grantable} />
        <ScopeGrid
          selected={form.scopes}
          onToggle={toggleScope}
          onSelectAll={selectAllScopes}
          onClearAll={clearAllScopes}
          allowedKeys={grantable}
        />
      </div>

      <FormFooter
        sticky={false}
        onCancel={() => setIsOpen(false)}
        submitLabel={t('team.create.submit')}
        pending={loading}
        pendingLabel={t('team.create.creating')}
      />
    </form>
  )
}
