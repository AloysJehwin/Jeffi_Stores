'use client'

import { useCallback, useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { FormButton, FormField, TextInput, badgeCls } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

// Card payments through the store's own Stripe account (a store outside India, with the platform switch on). The owner
// pastes a restricted key and the webhook signing secret; neither comes back from the server. Hidden when the route
// answers 404 (switch off, or an Indian store).

interface StripeStatus {
  mode: 'test' | 'live'
  connected: boolean
  keyHint: string | null
  keyUsable: boolean
  webhookSecretSet: boolean
  webhookUrl: string
  events: string[]
  permissions: { resource: string; access: string }[]
}

const URL_ = '/api/admin/integrations/stripe'

export default function StripeCard() {
  const t = useTranslations('admin.core.integrations.stripe')
  const confirm = useConfirm()
  const canWrite = useCanWrite('financial:write')
  const [status, setStatus] = useState<StripeStatus | null>(null)
  const [hidden, setHidden] = useState(false)
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(URL_, { credentials: 'include' })
      const data = res.ok ? await res.json() : null
      if (data && typeof data.webhookUrl === 'string' && Array.isArray(data.permissions)) setStatus(data)
      else setHidden(true)
    } catch {
      setHidden(true)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  async function send(method: string, body?: unknown, qs = '') {
    const res = await fetch(`${URL_}${qs}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null)
    const data = res ? await res.json().catch(() => ({})) : {}
    return { ok: !!res?.ok, data }
  }

  async function save() {
    setBusy('save')
    setNote(null)
    const { ok, data } = await send('PUT', { restricted_key: key, ...(secret ? { webhook_secret: secret } : {}) })
    setBusy(null)
    if (!ok) return setNote({ ok: false, text: data.error || t('saveFailed') })
    setKey('')
    setSecret('')
    setEditing(false)
    setNote({ ok: true, text: t('saved') })
    void load()
  }

  async function test() {
    setBusy('test')
    const { data } = await send('POST', undefined, '?action=test')
    setBusy(null)
    setNote({ ok: !!data.ok, text: data.message || data.error || t('testFailed') })
  }

  async function disconnect() {
    if (!(await confirm({ title: t('disconnect'), message: t('disconnectConfirm'), confirmLabel: t('disconnect'), variant: 'danger' }))) return
    setBusy('remove')
    const { ok, data } = await send('DELETE')
    setBusy(null)
    if (!ok) return setNote({ ok: false, text: data.error || t('saveFailed') })
    setNote({ ok: true, text: t('disconnected') })
    void load()
  }

  if (hidden || !status) return null
  const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => {})
  const showForm = canWrite && (editing || !status.connected)

  return (
    <div className="rounded-2xl border border-border-default bg-surface-secondary/40 p-4 sm:p-5 space-y-3" data-testid="stripe-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">{t('title')}</h3>
          <p className="text-xs text-foreground-muted">{t('subtitle')}</p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {status.mode === 'test' && <span className={badgeCls('amber')}>{t('testMode')}</span>}
          <span className={badgeCls(status.connected && status.keyUsable ? 'green' : 'muted')}>
            {status.connected ? t('connected') : t('notConnected')}
          </span>
        </div>
      </div>

      {note && (
        <p role="status" className={`text-xs break-words ${note.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
          {note.text}
        </p>
      )}

      {status.connected && (
        <div className="text-xs text-foreground-muted space-y-0.5">
          <div>
            {t('key')}: <Ltr className="font-mono text-foreground">{status.keyHint}</Ltr>
          </div>
          {!status.keyUsable && <div className="text-red-600 dark:text-red-400">{t('keyWrongMode')}</div>}
          {!status.webhookSecretSet && <div className="text-red-600 dark:text-red-400">{t('secretMissing')}</div>}
        </div>
      )}

      <div className="text-xs text-foreground-muted">
        <p className="font-medium text-foreground-secondary">{t('permissionsTitle')}</p>
        <ul className="mt-1 list-disc ps-5">
          {status.permissions.map(p => (
            <li key={p.resource}>
              <span dir="ltr">{p.resource}</span>: <span dir="ltr">{p.access}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="text-xs text-foreground-muted space-y-1">
        <p className="font-medium text-foreground-secondary">{t('webhookTitle')}</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-surface-secondary px-2 py-1 font-mono text-foreground">
            <Ltr>{status.webhookUrl}</Ltr>
          </code>
          <button type="button" onClick={() => copy(status.webhookUrl)} title={t('copy')} aria-label={t('copy')} className="shrink-0 p-1 rounded text-foreground-muted hover:bg-surface-secondary">
            <Copy className="w-4 h-4" />
          </button>
        </div>
        <p>{t('eventsTitle')}</p>
        <ul className="font-mono text-foreground ps-2">
          {status.events.map(e => (
            <li key={e}>
              <Ltr>{e}</Ltr>
            </li>
          ))}
        </ul>
      </div>

      {showForm && (
        <div className="space-y-3">
          <FormField label={t('keyLabel')} htmlFor="stripe-key" hint={status.mode === 'test' ? t('keyHintTest') : t('keyHintLive')}>
            <TextInput id="stripe-key" dir="ltr" autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} />
          </FormField>
          <FormField label={t('secretLabel')} htmlFor="stripe-secret" hint={status.webhookSecretSet ? t('secretKeep') : t('secretHint')}>
            <TextInput id="stripe-secret" dir="ltr" type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} />
          </FormField>
        </div>
      )}

      {!canWrite && !status.connected && <p className="text-xs text-foreground-muted">{t('ownerOnly')}</p>}

      <div className="flex flex-wrap gap-2">
        {showForm && (
          <FormButton type="button" onClick={save} pending={busy === 'save'} disabled={!key.trim() || busy !== null}>
            {t('save')}
          </FormButton>
        )}
        {status.connected && (
          <FormButton type="button" variant="secondary" onClick={test} pending={busy === 'test'} disabled={busy !== null}>
            {t('test')}
          </FormButton>
        )}
        {canWrite && status.connected && !editing && (
          <FormButton type="button" variant="secondary" onClick={() => setEditing(true)} disabled={busy !== null}>
            {t('replace')}
          </FormButton>
        )}
        {canWrite && status.connected && (
          <FormButton type="button" variant="secondary" onClick={disconnect} pending={busy === 'remove'} disabled={busy !== null}>
            {t('disconnect')}
          </FormButton>
        )}
      </div>
    </div>
  )
}
