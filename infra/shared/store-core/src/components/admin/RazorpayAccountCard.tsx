'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Copy } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useOverviewData } from '@/components/admin/overview/kit'
import { badgeCls, fieldInputCls, useActionToast } from '@/components/admin/kit'
import type { RazorpayAccountInfo } from '@/lib/payments/rzp-account'

const fmtAgo = (iso: string, t: ReturnType<typeof useTranslations>, locale: string, timeZone?: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return t('integrations.razorpay.minutesAgo', { count: Math.max(mins, 1) })
  if (mins < 48 * 60) return t('integrations.razorpay.hoursAgo', { count: Math.round(mins / 60) })
  return formatDate(iso, locale, { dateStyle: 'medium' }, timeZone)
}

/** The Razorpay account this store collects on: keys, webhook URL and events, and whether webhooks arrive. */
export default function RazorpayAccountCard() {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const { data, error, reload } = useOverviewData<RazorpayAccountInfo>('/api/admin/integrations/razorpay')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ key_id: '', key_secret: '', webhook_secret: '' })

  if (error) return null
  if (!data) return <div className="h-14 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />

  const own = data.kind === 'own' || data.ownFlag
  const noKeys = own && !data.keyId
  const stale = !data.lastWebhookAt || Date.now() - new Date(data.lastWebhookAt).getTime() > 3 * 86400000

  async function post(body: unknown) {
    const res = await fetch('/api/admin/integrations/razorpay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  }

  async function test() {
    setTesting(true)
    const { ok, data: r } = await post({ action: 'test' })
    setTesting(false)
    if (ok && r.ok) toast.success(r.message)
    else toast.error(r.message || r.error || t('integrations.razorpay.unreachable'))
  }

  async function save() {
    setSaving(true)
    const { ok, data: r } = await post({ action: 'save', ...form })
    setSaving(false)
    if (!ok) return toast.error(r.error || t('integrations.razorpay.saveFailed'))
    toast.success(r.message || t('integrations.razorpay.saved'))
    setForm({ key_id: '', key_secret: '', webhook_secret: '' })
    setEditing(false)
    reload()
  }

  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start">
        <span className="flex min-w-0 items-center gap-2">
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          <span className="text-sm font-semibold text-foreground">{t('integrations.razorpay.title')}</span>
          <span className="truncate text-xs text-foreground-muted">
            {own ? t('integrations.razorpay.ownAccount') : t('integrations.razorpay.centralAccount')}
            {data.keyId ? ` · ${data.keyId}` : ''}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {/* i18n-keys: admin.core.integrations.razorpay.mode.* */}
          {data.mode && <span className={badgeCls(data.mode === 'live' ? 'green' : 'amber')}>{t.has(`integrations.razorpay.mode.${data.mode}`) ? t(`integrations.razorpay.mode.${data.mode}`) : data.mode}</span>}
          {noKeys ? (
            <span className={badgeCls('red')}>{t('integrations.razorpay.keysNotSet')}</span>
          ) : (
            <span className={badgeCls(stale ? 'amber' : 'green')}>{data.lastWebhookAt ? t('integrations.razorpay.webhookAgo', { ago: fmtAgo(data.lastWebhookAt, t, locale, timeZone) }) : t('integrations.razorpay.noWebhook')}</span>
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-border-default px-4 py-4 text-sm">
          {data.kind === 'central' && (
            <p className="text-xs text-foreground-muted">{t('integrations.razorpay.centralNote')}</p>
          )}
          {noKeys && <p className="text-xs text-red-600 dark:text-red-400">{t('integrations.razorpay.noKeysWarning')}</p>}

          {data.webhookUrl && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground-secondary">{t('integrations.shared.webhook')}</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-surface-secondary px-2 py-1.5 text-xs">{data.webhookUrl}</code>
                <button
                  type="button"
                  title={t('integrations.shared.copy')}
                  aria-label={t('integrations.shared.copy')}
                  onClick={() => navigator.clipboard.writeText(data.webhookUrl!).then(() => toast.success(t('integrations.shared.copied')))}
                  className="control-sm border border-border-default"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-foreground-muted">
                {data.webhookSecretSet
                  ? t('integrations.razorpay.webhookHelpSet')
                  : t.rich('integrations.razorpay.webhookHelpMissing', { missing: chunks => <span className="text-red-600 dark:text-red-400">{chunks}</span> })}
              </p>
              <div className="flex flex-wrap gap-1">
                {data.events.map(e => (
                  <span key={e} className="rounded border border-border-default px-1.5 py-0.5 font-mono text-[10px] text-foreground-secondary">
                    {e}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {canWrite && data.keyId && (
              <button type="button" onClick={test} disabled={testing} className="control-md border border-border-default font-medium disabled:opacity-50">
                {testing ? t('integrations.shared.testing') : t('integrations.shared.testConnection')}
              </button>
            )}
            {data.editable && !editing && (
              <button type="button" onClick={() => setEditing(true)} className="control-md border border-border-default font-medium">
                {data.keyId ? t('integrations.razorpay.changeKeys') : t('integrations.razorpay.addKeys')}
              </button>
            )}
          </div>

          {editing && (
            <div className="space-y-3 rounded-lg border border-border-default p-3">
              <p className="text-[11px] text-foreground-muted">
                {t('integrations.razorpay.keysHelp')}
              </p>
              {(['key_id', 'key_secret', 'webhook_secret'] as const).map(k => (
                <label key={k} className="block">
                  <span className="mb-1 block text-xs font-medium text-foreground-secondary">
                    {k === 'key_id'
                      ? t('integrations.razorpay.keyId')
                      : k === 'key_secret'
                        ? t('integrations.razorpay.keySecret')
                        : data.webhookSecretSet
                          ? t('integrations.razorpay.webhookSecretKeep')
                          : t('integrations.razorpay.webhookSecret')}
                  </span>
                  <input
                    type={k === 'key_id' ? 'text' : 'password'}
                    autoComplete="off"
                    value={form[k]}
                    onChange={e => setForm({ ...form, [k]: e.target.value })}
                    placeholder={k === 'key_id' ? 'rzp_live_…' : ''}
                    className={fieldInputCls}
                  />
                </label>
              ))}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={save}
                  disabled={saving || !form.key_id || !form.key_secret}
                  className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50"
                >
                  {saving ? t('integrations.shared.checking') : t('integrations.razorpay.saveKeys')}
                </button>
                <button type="button" onClick={() => setEditing(false)} className="control-md border border-border-default font-medium">
                  {tc('actions.cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
