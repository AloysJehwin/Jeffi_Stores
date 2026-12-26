'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { btnPrimary, inputCls, useActionToast } from '@/components/admin/kit'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from '@/lib/support/inbox-types'
import { waApi } from './api'
import type { T } from './BusinessHeader'

type Greeting = NonNullable<InboxSettings['greeting']>
type Away = NonNullable<InboxSettings['away']>

const intIn = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max

const ERRORS = {
  greetingLong: 'The greeting message is longer than 1000 characters',
  greetingEmpty: 'Write the greeting message, or switch it off',
  greetingDays: 'Greeting: days must be 1 to 365',
  awayLong: 'The away message is longer than 1000 characters',
  awayEmpty: 'Write the away message, or switch it off',
  awayHours: 'Away: hours must be 1 to 168',
}

// i18n-keys: admin.customers.waApp.auto.error.*
/** The first thing wrong with the greeting / away message, or null; English without a translator. */
export function autoMessagesError(g: Greeting, a: Away, t?: T): string | null {
  const say = (k: keyof typeof ERRORS) => (t ? t(`waApp.auto.error.${k}`) : ERRORS[k])
  if (g.text.length > 1000) return say('greetingLong')
  if (g.enabled && !g.text.trim()) return say('greetingEmpty')
  if (!intIn(g.idleDays, 1, 365)) return say('greetingDays')
  if (a.text.length > 1000) return say('awayLong')
  if (a.enabled && !a.text.trim()) return say('awayEmpty')
  if (!intIn(a.cooldownHours, 1, 168)) return say('awayHours')
  return null
}

const num = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, '')) || 0)

/** Greeting and away messages (WhatsApp Business style); saves the whole settings object with them. */
export default function AutoMessagesSettings({ settings, owner: isOwner, onSaved }: { settings: InboxSettings; owner: boolean; onSaved: () => Promise<void> }) {
  const toast = useActionToast()
  const owner = useCanWrite('whatsapp') && isOwner
  const t = useTranslations('admin.customers')
  const [g, setG] = useState<Greeting>(settings.greeting ?? DEFAULT_INBOX_SETTINGS.greeting!)
  const [a, setA] = useState<Away>(settings.away ?? DEFAULT_INBOX_SETTINGS.away!)
  const [saving, setSaving] = useState(false)
  const error = autoMessagesError(g, a, t)
  const hasHours = !!settings.hours

  const save = async () => {
    setSaving(true)
    const r = await waApi('settings', 'PUT', { ...settings, greeting: { ...g, text: g.text.trim() }, away: { ...a, text: a.text.trim() } })
    setSaving(false)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.couldNotSave'))
    toast.success(t('waApp.auto.saved'))
    await onSaved()
  }

  return (
    <section className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">{t('waApp.auto.title')}</h3>
      <p className="mt-0.5 text-xs text-foreground-muted">{t('waApp.auto.intro')}</p>

      <div className="mt-3 space-y-5 max-md:space-y-4">
        <div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={g.enabled} disabled={!owner} onChange={e => setG(x => ({ ...x, enabled: e.target.checked }))} />
            <span className="min-w-0">
              <span className="block font-medium text-foreground">{t('waApp.auto.greeting')}</span>
              <span className="block text-xs text-foreground-muted">{t('waApp.auto.greetingHint')}</span>
            </span>
          </label>
          <AIEnrichButton fieldLabel={t('waApp.auto.greetingText')} value={g.text} onChange={v => setG(x => ({ ...x, text: v }))} scope="customers:write" format="plain" multiline write maxLength={1000} context="The greeting the store's WhatsApp number sends automatically when a customer messages after being away for a while. Short, warm, in the store's voice.">
            <textarea aria-label={t('waApp.auto.greetingText')} className={`${inputCls} mt-2 min-h-20`} maxLength={1000} rows={3} value={g.text} disabled={!owner} onChange={e => setG(x => ({ ...x, text: e.target.value }))} />
          </AIEnrichButton>
          <p className="mt-1 text-end text-[11px] text-foreground-muted">{g.text.length}/1000</p>
          <div className="max-w-xs">
            <label htmlFor="wa-greet-days" className="block text-xs text-foreground-muted">{t('waApp.auto.greetingDays')}</label>
            <input id="wa-greet-days" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={g.idleDays} disabled={!owner} onChange={e => setG(x => ({ ...x, idleDays: num(e.target.value, 365) }))} />
          </div>
        </div>

        <div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={a.enabled} disabled={!owner} onChange={e => setA(x => ({ ...x, enabled: e.target.checked }))} />
            <span className="min-w-0">
              <span className="block font-medium text-foreground">{t('waApp.auto.away')}</span>
              <span className="block text-xs text-foreground-muted">{t('waApp.auto.awayHint')}</span>
            </span>
          </label>
          <AIEnrichButton fieldLabel={t('waApp.auto.awayText')} value={a.text} onChange={v => setA(x => ({ ...x, text: v }))} scope="customers:write" format="plain" multiline write maxLength={1000} context="The away message the store's WhatsApp number sends automatically when a customer messages outside business hours. Say the team is away and will reply when back; do not promise exact times.">
            <textarea aria-label={t('waApp.auto.awayText')} className={`${inputCls} mt-2 min-h-20`} maxLength={1000} rows={3} value={a.text} disabled={!owner} onChange={e => setA(x => ({ ...x, text: e.target.value }))} />
          </AIEnrichButton>
          <p className="mt-1 text-end text-[11px] text-foreground-muted">{a.text.length}/1000</p>
          <div className="max-w-xs">
            <label htmlFor="wa-away-hours" className="block text-xs text-foreground-muted">{t('waApp.auto.awayHours')}</label>
            <input id="wa-away-hours" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={a.cooldownHours} disabled={!owner} onChange={e => setA(x => ({ ...x, cooldownHours: num(e.target.value, 168) }))} />
          </div>
          <p className={`mt-2 text-xs ${a.enabled && !hasHours ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-muted'}`}>
            {t('waApp.auto.usesHours')}
          </p>
        </div>
      </div>

      {error && owner && <p role="alert" className="mt-3 text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!owner || saving || !!error} onClick={save}>{saving ? t('waApp.saving') : t('waApp.auto.save')}</button>
        {!owner && <span className="text-xs text-foreground-muted">{t('waApp.ownerOnly')}</span>}
      </div>
    </section>
  )
}
