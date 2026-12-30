'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Copy } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { badgeCls } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'

// Ship24 for a store outside India: the store's own account tracks parcels sent with its own carrier. The owner pastes
// the key and the webhook secret; the address to paste at Ship24 is shown to anyone who reads orders.

type Info = { connected: boolean; webhookSecretSet: boolean; updatedAt: string | null; webhookUrl: string; editable: boolean }
type Note = { ok: boolean; text: string } | null

const API = '/api/admin/integrations/ship24'
const PRICING = 'https://www.ship24.com/pricing/'

// i18n-keys: admin.core.ship24.card.test.*
const TEST_IDS: Record<string, string> = { unauthorized: 'keyRefused', quota: 'quota', no_plan: 'noPlan', unavailable: 'unreachable', not_connected: 'notConnected' }

export default function Ship24Card() {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('credentials')
  const confirm = useConfirm()
  const [info, setInfo] = useState<Info | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [note, setNote] = useState<Note>(null)

  const load = useCallback(async () => {
    const res = await fetch(API, { cache: 'no-store' }).catch(() => null)
    setInfo(res?.ok ? await res.json().catch(() => null) : null)
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const editable = canWrite && !!info?.editable

  async function send(kind: 'save' | 'test' | 'remove') {
    setBusy(kind)
    setNote(null)
    try {
      const res = await fetch(API, {
        method: kind === 'remove' ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: kind === 'remove' ? undefined : JSON.stringify(kind === 'save' ? { action: 'save', api_key: apiKey, webhook_secret: secret } : { action: 'test' }),
      })
      const data = await res.json().catch(() => ({}))
      if (kind === 'test') {
        setNote(data?.ok ? { ok: true, text: t('ship24.card.test.ok') } : { ok: false, text: t(`ship24.card.test.${TEST_IDS[data?.reason] ?? 'unreachable'}`) })
      } else if (!res.ok) {
        setNote({ ok: false, text: data?.error || t('ship24.card.failed') })
      } else {
        setNote({ ok: true, text: t(kind === 'save' ? 'ship24.card.saved' : 'ship24.card.removed') })
        setApiKey('')
        setSecret('')
        await load()
      }
    } catch {
      setNote({ ok: false, text: t('ship24.card.failed') })
    } finally {
      setBusy(null)
    }
  }

  const connected = !!info?.connected
  return (
    <div className="rounded-2xl border border-border-default bg-surface-secondary/40 p-4 sm:p-5 flex flex-col" data-testid="ship24-card">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h3 className="text-sm font-bold text-foreground">Ship24</h3>
        <span className={`shrink-0 ${badgeCls(connected ? 'green' : 'muted')}`}>
          {connected ? t('integrations.popup.connected') : t('integrations.popup.notConnected')}
        </span>
      </div>
      <p className="text-xs text-foreground-muted mb-1">{t('ship24.card.subtitle')}</p>
      <p className="text-xs text-foreground-muted mb-4">
        {t.rich('ship24.card.plans', {
          link: chunks => (
            <a href={PRICING} target="_blank" rel="noopener noreferrer" className="underline">
              {chunks}
            </a>
          ),
        })}
      </p>

      {info && (
        <div className="space-y-3">
          <FormField label={t('ship24.card.webhookUrl')} hint={t('ship24.card.webhookHint')}>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg border border-border-default bg-surface px-3 py-2 text-xs text-foreground">
                <Ltr>{info.webhookUrl}</Ltr>
              </code>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(info.webhookUrl)}
                title={t('ship24.card.copy')}
                aria-label={t('ship24.card.copy')}
                className="shrink-0 p-2 rounded-lg text-foreground-muted hover:bg-surface-secondary"
              >
                <Copy className="w-4 h-4" />
              </button>
            </div>
          </FormField>

          {editable ? (
            <form
              className="space-y-3"
              onSubmit={e => {
                e.preventDefault()
                void send('save')
              }}
            >
              <FormField label={t('ship24.card.apiKey')} htmlFor="ship24-api-key" hint={connected ? t('ship24.card.apiKeyHint') : undefined} required>
                <TextInput id="ship24-api-key" type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} />
              </FormField>
              <FormField label={t('ship24.card.webhookSecret')} htmlFor="ship24-webhook-secret" hint={info.webhookSecretSet ? t('ship24.card.secretKept') : t('ship24.card.secretHint')}>
                <TextInput id="ship24-webhook-secret" type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} />
              </FormField>
              <div className="flex flex-wrap items-center gap-2">
                <FormButton type="submit" disabled={apiKey.trim().length < 8 || !!busy} pending={busy === 'save'} pendingLabel={t('ship24.card.saving')}>
                  {connected ? t('ship24.card.update') : t('ship24.card.connect')}
                </FormButton>
                {connected && (
                  <>
                    <FormButton type="button" variant="secondary" disabled={!!busy} pending={busy === 'test'} pendingLabel={t('ship24.card.testing')} onClick={() => void send('test')}>
                      {t('ship24.card.test.button')}
                    </FormButton>
                    <FormButton
                      type="button"
                      variant="secondary"
                      disabled={!!busy}
                      pending={busy === 'remove'}
                      pendingLabel={t('ship24.card.removing')}
                      onClick={async () => {
                        const ok = await confirm({ title: t('ship24.card.disconnect'), message: t('ship24.card.confirmRemove'), confirmLabel: t('ship24.card.disconnect'), variant: 'danger' })
                        if (ok) void send('remove')
                      }}
                    >
                      {t('ship24.card.disconnect')}
                    </FormButton>
                  </>
                )}
              </div>
            </form>
          ) : (
            <p className="text-xs text-foreground-muted">{t('ship24.card.ownerOnly')}</p>
          )}
        </div>
      )}

      {note && (
        <p className={`mt-3 text-xs break-words ${note.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`} role="status">
          {note.text}
        </p>
      )}
    </div>
  )
}
