'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { FormButton, FormField, TextInput, badgeCls } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

// Payments through the store's own PayPal account (a store outside India, with the platform switch on). The owner
// pastes the REST app's client ID and secret; saving registers the webhook by itself, so there is nothing else to paste.
// The secret never comes back from the server. Hidden when the route answers 404 (switch off, or an Indian store).

interface PaypalStatus {
  mode: 'sandbox' | 'live'
  connected: boolean
  clientIdHint: string | null
  keysUsable: boolean
  webhookSet: boolean
  webhookUrl: string
  currency: string
  currencySupported: boolean
}

const URL_ = '/api/admin/integrations/paypal'

export default function PaypalCard() {
  const t = useTranslations('admin.core.integrations.paypal')
  const confirm = useConfirm()
  const canWrite = useCanWrite('financial:write')
  const [status, setStatus] = useState<PaypalStatus | null>(null)
  const [hidden, setHidden] = useState(false)
  const [editing, setEditing] = useState(false)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(URL_, { credentials: 'include' })
      const data = res.ok ? await res.json() : null
      if (data && typeof data.webhookUrl === 'string' && typeof data.currencySupported === 'boolean') setStatus(data)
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
    const { ok, data } = await send('PUT', { client_id: clientId.trim(), ...(secret ? { secret } : {}) })
    setBusy(null)
    if (!ok) return setNote({ ok: false, text: data.error || t('saveFailed') })
    setClientId('')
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
  const showForm = canWrite && (editing || !status.connected)
  const live = status.connected && status.keysUsable && status.webhookSet && status.currencySupported

  return (
    <div className="rounded-2xl border border-border-default bg-surface-secondary/40 p-4 sm:p-5 space-y-3" data-testid="paypal-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">{t('title')}</h3>
          <p className="text-xs text-foreground-muted">{t('subtitle')}</p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {status.mode === 'sandbox' && <span className={badgeCls('amber')}>{t('sandbox')}</span>}
          <span className={badgeCls(live ? 'green' : 'muted')}>{status.connected ? t('connected') : t('notConnected')}</span>
        </div>
      </div>

      {!status.currencySupported && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {t('currencyUnsupported', { currency: status.currency })}
        </p>
      )}

      {note && (
        <p role="status" className={`text-xs break-words ${note.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
          {note.text}
        </p>
      )}

      {status.connected && (
        <div className="text-xs text-foreground-muted space-y-0.5">
          <div>
            {t('clientId')}: <Ltr className="font-mono text-foreground">{status.clientIdHint}</Ltr>
          </div>
          {!status.keysUsable && <div className="text-red-600 dark:text-red-400">{t('wrongMode')}</div>}
          {!status.webhookSet && <div className="text-red-600 dark:text-red-400">{t('webhookMissing')}</div>}
        </div>
      )}

      <div className="text-xs text-foreground-muted space-y-1">
        <p>{t('howTo')}</p>
        <p className="font-medium text-foreground-secondary">{t('webhookTitle')}</p>
        <code className="block break-all rounded bg-surface-secondary px-2 py-1 font-mono text-foreground">
          <Ltr>{status.webhookUrl}</Ltr>
        </code>
      </div>

      {showForm && (
        <div className="space-y-3">
          <FormField label={t('clientIdLabel')} htmlFor="paypal-client-id" hint={status.mode === 'sandbox' ? t('clientIdHintSandbox') : t('clientIdHintLive')}>
            <TextInput id="paypal-client-id" dir="ltr" autoComplete="off" spellCheck={false} value={clientId} onChange={e => setClientId(e.target.value)} />
          </FormField>
          <FormField label={t('secretLabel')} htmlFor="paypal-secret" hint={status.connected ? t('secretKeep') : t('secretHint')}>
            <TextInput id="paypal-secret" dir="ltr" type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} />
          </FormField>
        </div>
      )}

      {!canWrite && !status.connected && <p className="text-xs text-foreground-muted">{t('ownerOnly')}</p>}

      <div className="flex flex-wrap gap-2">
        {showForm && (
          <FormButton type="button" onClick={save} pending={busy === 'save'} disabled={!clientId.trim() || busy !== null}>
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
