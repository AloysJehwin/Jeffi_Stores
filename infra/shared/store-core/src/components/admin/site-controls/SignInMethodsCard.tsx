'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import Toggle from '@/components/ui/Toggle'
import { Badge, CopyValue, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit'
import { SocialIcon } from '@/components/auth/SocialIcons'
import { SOCIAL_LABEL, type SocialProvider } from '@/lib/auth/social/types'
import type { SignInMethodAdminView } from '@/lib/auth/social/config'

type Field = 'clientId' | 'clientSecret' | 'teamId' | 'keyId' | 'privateKey'
type FieldLabel = Field | 'appId' | 'appSecret' | 'servicesId'

// Blurb and steps: admin.core.siteControls.signIn.providers.<provider>; field labels: signIn.fields.<label>.
interface ProviderCopy {
  consoleUrl: string
  consoleLabel: string
  fields: Array<{ key: Field; label: FieldLabel; placeholder?: string; secret?: boolean; multiline?: boolean }>
}

const COPY: Record<SocialProvider, ProviderCopy> = {
  google: {
    consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    consoleLabel: 'Google Cloud Console',
    fields: [
      { key: 'clientId', label: 'clientId', placeholder: '1234567890-abc.apps.googleusercontent.com' },
      { key: 'clientSecret', label: 'clientSecret', secret: true },
    ],
  },
  facebook: {
    consoleUrl: 'https://developers.facebook.com/apps',
    consoleLabel: 'Meta for Developers',
    fields: [
      { key: 'clientId', label: 'appId', placeholder: '1234567890123456' },
      { key: 'clientSecret', label: 'appSecret', secret: true },
    ],
  },
  apple: {
    consoleUrl: 'https://developer.apple.com/account/resources/identifiers/list/serviceId',
    consoleLabel: 'Apple Developer',
    fields: [
      { key: 'clientId', label: 'servicesId', placeholder: 'com.yourstore.signin' },
      { key: 'teamId', label: 'teamId', placeholder: 'ABCDE12345' },
      { key: 'keyId', label: 'keyId', placeholder: 'ABCDE12345' },
      { key: 'privateKey', label: 'privateKey', secret: true, multiline: true, placeholder: '-----BEGIN PRIVATE KEY-----' },
    ],
  },
  github: {
    consoleUrl: 'https://github.com/settings/developers',
    consoleLabel: 'GitHub Developer settings',
    fields: [
      { key: 'clientId', label: 'clientId' },
      { key: 'clientSecret', label: 'clientSecret', secret: true },
    ],
  },
}

const EMPTY: Record<Field, string> = { clientId: '', clientSecret: '', teamId: '', keyId: '', privateKey: '' }

function ProviderCard({
  initial,
  redirectUris,
}: {
  initial: SignInMethodAdminView
  redirectUris: Array<{ label: string; uri: string }>
}) {
  const p = initial.provider
  const copy = COPY[p]
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [m, setM] = useState(initial)
  const [values, setValues] = useState<Record<Field, string>>({ ...EMPTY, clientId: initial.clientId, teamId: initial.teamId, keyId: initial.keyId })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function call(method: 'PUT' | 'DELETE', body?: Record<string, unknown>): Promise<SignInMethodAdminView | null> {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/sign-in-methods/${p}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || t('siteControls.toast.saveFailed'))
        showToast(data?.error || t('siteControls.toast.saveFailed'), 'error')
        return null
      }
      const next = data.method as SignInMethodAdminView
      setM(next)
      setValues({ ...EMPTY, clientId: next.clientId, teamId: next.teamId, keyId: next.keyId })
      return next
    } finally {
      setBusy(false)
    }
  }

  async function toggle(enabled: boolean) {
    if (await call('PUT', { enabled })) showToast(enabled ? t('siteControls.signIn.on', { provider: SOCIAL_LABEL[p] }) : t('siteControls.signIn.off', { provider: SOCIAL_LABEL[p] }), 'success')
  }

  async function save() {
    const body: Record<string, string> = {}
    for (const f of copy.fields) body[f.key] = values[f.key].trim()
    if (await call('PUT', body)) showToast(tc('status.saved'), 'success')
  }

  async function remove() {
    if (!(await confirm({ title: t('siteControls.signIn.removeTitle', { provider: SOCIAL_LABEL[p] }), message: t('siteControls.signIn.removeMessage', { provider: SOCIAL_LABEL[p] }), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    if (await call('DELETE')) showToast(t('siteControls.signIn.removed'), 'success')
  }

  const canToggle = canWrite && !busy && (p === 'google' || m.configured)
  const status =
    !m.enabled ? (
      <Badge tone="muted">{t('siteControls.signIn.badgeOff')}</Badge>
    ) : m.configured ? (
      <Badge tone="green">{t('siteControls.signIn.badgeOwn')}</Badge>
    ) : p === 'google' ? (
      <Badge tone="blue">{t('siteControls.signIn.badgePlatform')}</Badge>
    ) : (
      <Badge tone="muted">{t('siteControls.signIn.badgeNone')}</Badge>
    )

  return (
    <section className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 text-foreground">
            <SocialIcon provider={p} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">{SOCIAL_LABEL[p]}</h2>
              {status}
            </div>
            {/* i18n-keys: admin.core.siteControls.signIn.providers.* */}
            <p className="text-xs text-foreground-muted mt-1">{t(`siteControls.signIn.providers.${p}.blurb`)}</p>
          </div>
        </div>
        <Toggle checked={m.enabled} onChange={toggle} disabled={!canToggle} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4">
        {copy.fields.map(f => {
          const stored = f.secret && m.configured
          const placeholder = stored
            ? f.key === 'privateKey'
              ? t('siteControls.signIn.storedKey')
              : t('siteControls.signIn.storedSecret', { last4: m.secretLast4 })
            : f.placeholder
          const id = `signin-${p}-${f.key}`
          return (
            <div key={f.key} className={f.multiline ? 'lg:col-span-2' : ''}>
              <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1">
                {/* i18n-keys: admin.core.siteControls.signIn.fields.* */}
                {t(`siteControls.signIn.fields.${f.label}`)}
              </label>
              {f.multiline ? (
                <textarea
                  id={id}
                  rows={4}
                  value={values[f.key]}
                  placeholder={placeholder}
                  onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))}
                  disabled={busy || !canWrite}
                  spellCheck={false}
                  autoComplete="off"
                  className={`${inputCls} font-mono text-xs disabled:opacity-60`}
                />
              ) : (
                <input
                  id={id}
                  type={f.secret ? 'password' : 'text'}
                  value={values[f.key]}
                  placeholder={placeholder}
                  onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))}
                  disabled={busy || !canWrite}
                  spellCheck={false}
                  autoComplete={f.secret ? 'new-password' : 'off'}
                  className={`${inputCls} disabled:opacity-60`}
                />
              )}
            </div>
          )
        })}
      </div>

      <div>
        <p className="text-sm font-medium text-foreground mb-1">{redirectUris.length > 1 ? t('siteControls.signIn.redirectUris') : t('siteControls.signIn.redirectUri')}</p>
        <ul className="space-y-1.5">
          {redirectUris.map(r => (
            <li key={r.uri} className="flex items-center gap-2 rounded-lg border border-border-default bg-surface px-3 py-2">
              <span title={r.label} className="shrink-0 text-xs text-foreground-muted w-28 max-sm:w-20 truncate">{r.label}</span>
              <code title={r.uri} className="min-w-0 flex-1 truncate text-xs text-foreground">{r.uri}</code>
              <CopyValue value={r.uri} label={t('siteControls.signIn.copyUri')} />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-foreground-muted">
          {t(`siteControls.signIn.providers.${p}.steps`)}{' '}
          <a href={copy.consoleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-600 dark:text-accent-400 hover:underline">
            {copy.consoleLabel}
            <ExternalLink className="w-3 h-3" />
          </a>
        </p>
      </div>

      {error && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}

      {canWrite && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={save} disabled={busy} className={btnPrimary}>
            {busy ? t('siteControls.signIn.saving') : tc('actions.save')}
          </button>
          {m.configured && (
            <button type="button" onClick={remove} disabled={busy} className={btnGhost}>
              {t('siteControls.signIn.removeApp')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export default function SignInMethodsCard({
  methods,
  redirectUris,
}: {
  methods: SignInMethodAdminView[]
  redirectUris: Record<SocialProvider, Array<{ label: string; uri: string }>>
}) {
  const t = useTranslations('admin.core')
  return (
    <>
      <p className="text-sm text-foreground-secondary">
        {t('siteControls.signIn.intro')}
      </p>
      {methods.map(m => (
        <ProviderCard key={m.provider} initial={m} redirectUris={redirectUris[m.provider] ?? []} />
      ))}
    </>
  )
}
