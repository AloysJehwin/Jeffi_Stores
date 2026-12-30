'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { MessageSquare, MessagesSquare, PhoneCall, RotateCcw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { asText, clearSettings, isOverridden, keyStatus, providerLabel, putSettings, type ProvidersData } from './model'
import { SaveButton, StatusLine, btnSmall, useKeyStatusText, useProviderName, useSaveError, useSectionSave } from './parts'

// Row 1 of Settings → Providers: who sends SMS and WhatsApp, and who places Outreach calls.
// The controller edits them; a store sees its messaging providers read-only and no calling. numbersHref (the controller's
// platform view) links each card to the numbers that provider sends from or calls with.

type Key = 'sms_provider' | 'whatsapp_provider' | 'voice_provider'
const CHANNELS: { key: Key; label: string; icon: typeof MessageSquare; options: string[] }[] = [
  { key: 'sms_provider', label: 'SMS', icon: MessageSquare, options: ['twilio', 'aws'] },
  { key: 'whatsapp_provider', label: 'WhatsApp', icon: MessagesSquare, options: ['twilio', 'aws', 'meta'] },
  { key: 'voice_provider', label: 'Calling', icon: PhoneCall, options: ['exotel', 'twilio_test'] },
]

export default function ChannelProviders({ data, flagship, canWrite, onSaved, numbersHref }: { data: ProvidersData; flagship: boolean; canWrite: boolean; onSaved: () => Promise<void>; numbersHref?: string }) {
  const t = useTranslations('admin.kit')
  const nameOf = useProviderName()
  const keyText = useKeyStatusText()
  const errorText = useSaveError()
  // SMS and WhatsApp are names; only the calling channel has a word to translate.
  const channelLabel = (c: (typeof CHANNELS)[number]) => (c.key === 'voice_provider' ? t('providers.channels.calling') : c.label)
  const toast = useActionToast()
  const store = data.scope.kind === 'store'
  const tenantId = store ? (data.scope.tenantId ?? null) : null
  const shown = CHANNELS.filter(c => c.key !== 'voice_provider' || (flagship && !store))
  const editable = (k: Key) => canWrite && (k === 'voice_provider' ? data.canEdit.calling : data.canEdit.messaging)

  const saved = useMemo<Record<Key, string>>(
    () => ({
      sms_provider: asText(data.settings.sms_provider),
      whatsapp_provider: asText(data.settings.whatsapp_provider),
      voice_provider: asText(data.settings.voice_provider) || data.voice?.provider || '',
    }),
    [data]
  )
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const { state, run, touch } = useSectionSave(t('providers.title'))
  const changed = shown.filter(c => editable(c.key) && draft[c.key] && draft[c.key] !== saved[c.key])
  const anyEditable = shown.some(c => editable(c.key))

  // Under the picker: who is really sending, and what the chosen provider still needs when it can't yet.
  function note(k: Key, value: string): string | null {
    if (k === 'voice_provider') return null
    const ch = k === 'sms_provider' ? 'sms' : 'whatsapp'
    const label = ch === 'sms' ? 'SMS' : 'WhatsApp'
    const ready = data.messaging?.[ch]
    const eff = data.messagingEffective?.[ch]
    if (!ready || !eff) return null
    const rd = ready as Record<string, boolean>
    const chosen: 'twilio' | 'aws' | 'meta' = value === 'aws' || value === 'twilio' || (value === 'meta' && ch === 'whatsapp') ? value : eff.chosen
    const other = chosen === 'twilio' ? 'aws' : 'twilio'
    if (rd[chosen] !== false) return t('providers.channels.sendingThrough', { provider: providerLabel(chosen) })
    // `requires` names env vars, so only the controller is sent it.
    const needs = eff.requires?.[chosen]
    const sentence =
      rd[other] === false
        ? t('providers.channels.neither', { first: providerLabel(chosen === 'meta' ? 'meta' : 'twilio'), second: providerLabel(chosen === 'meta' ? 'twilio' : 'aws'), channel: label })
        : t('providers.channels.fallback', { provider: providerLabel(chosen), channel: label, other: providerLabel(other) })
    return needs ? `${sentence} ${t('providers.channels.needed', { needs })}` : sentence
  }

  const save = () => run(() => putSettings(tenantId, changed.map(c => [c.key, draft[c.key]])), onSaved)
  async function reset(k: Key) {
    const r = await clearSettings(tenantId, [k])
    toast.result({ ok: r.ok, text: r.ok ? t('providers.channels.resetDone', { channel: channelLabel(CHANNELS.find(c => c.key === k)!) }) : errorText(r) })
    if (r.ok) await onSaved()
  }

  return (
    <section aria-labelledby="providers-channels" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="providers-channels" className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
          {shown.length > 2 ? t('providers.channels.messagingAndCalling') : t('providers.channels.messaging')}
        </h3>
        {anyEditable && <SaveButton label={t('providers.channels.save')} dirty={changed.length > 0} state={state} onSave={save} />}
      </div>
      <div className={`grid grid-cols-1 gap-3 ${shown.length > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
        {shown.map(c => {
          const value = draft[c.key]
          const canEdit = editable(c.key)
          const override = isOverridden(data, c.key)
          const ready = c.key === 'voice_provider' ? undefined : data.messaging?.[c.key === 'sms_provider' ? 'sms' : 'whatsapp']
          const status = flagship && data.secrets && value ? keyStatus(data.secrets, value, (ready as Record<string, boolean> | undefined)?.[value]) : null
          const Icon = c.icon
          return (
            <div key={c.key} className="min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-foreground-muted">
                  <Icon aria-hidden className="h-3.5 w-3.5" />
                  {channelLabel(c)}
                </span>
                {store && flagship && (override ? <Badge tone="blue">{t('providers.storeOverride')}</Badge> : <Badge>{t('providers.inherited')}</Badge>)}
              </div>
              {canEdit ? (
                <AdminSelect
                  className="w-full"
                  sm
                  ariaLabel={t('providers.channels.providerOf', { channel: channelLabel(c) })}
                  value={value}
                  placeholder={t('providers.channels.notSet')}
                  onChange={v => {
                    touch()
                    setDraft(d => ({ ...d, [c.key]: v }))
                  }}
                  options={c.options.map(o => {
                    const ok = (ready as Record<string, boolean> | undefined)?.[o]
                    return { value: o, label: nameOf(o), hint: ok === false ? t('providers.keys.notReady') : undefined }
                  })}
                />
              ) : (
                <p className="text-base font-semibold text-foreground">{value ? nameOf(value) : t('providers.platformDefault')}</p>
              )}
              {note(c.key, value) && (
                <p className="mt-2 text-xs text-foreground-muted" role="status">
                  {note(c.key, value)}
                </p>
              )}
              <div className="mt-2 flex min-h-5 items-center justify-between gap-2">
                {status ? (
                  <StatusLine ok={status.ok} mono={status.secret}>
                    {keyText(status)}
                  </StatusLine>
                ) : !flagship ? (
                  <span className="text-xs text-foreground-muted">{t('providers.channels.managed')}</span>
                ) : !value ? (
                  <span className="text-xs text-foreground-muted">{t('providers.channels.notSetKeep')}</span>
                ) : (
                  <span />
                )}
                {numbersHref && !store && (
                  <Link href={numbersHref} className="shrink-0 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
                    {t('providers.channels.numbers')}
                  </Link>
                )}
                {store && override && canEdit && (
                  <button type="button" className={btnSmall} onClick={() => reset(c.key)} aria-label={t('providers.channels.resetAria', { channel: channelLabel(c) })}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('providers.reset')}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
