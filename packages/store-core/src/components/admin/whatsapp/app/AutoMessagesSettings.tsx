'use client'

import { useState } from 'react'
import { btnPrimary, inputCls, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from '@/lib/support/inbox-types'
import { waApi } from './api'

type Greeting = NonNullable<InboxSettings['greeting']>
type Away = NonNullable<InboxSettings['away']>

const intIn = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max

/** The first thing wrong with the greeting / away message, or null. */
export function autoMessagesError(g: Greeting, a: Away): string | null {
  if (g.text.length > 1000) return 'The greeting message is longer than 1000 characters'
  if (g.enabled && !g.text.trim()) return 'Write the greeting message, or switch it off'
  if (!intIn(g.idleDays, 1, 365)) return 'Greeting: days must be 1 to 365'
  if (a.text.length > 1000) return 'The away message is longer than 1000 characters'
  if (a.enabled && !a.text.trim()) return 'Write the away message, or switch it off'
  if (!intIn(a.cooldownHours, 1, 168)) return 'Away: hours must be 1 to 168'
  return null
}

const num = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, '')) || 0)

/** Greeting and away messages (WhatsApp Business style); saves the whole settings object with them. */
export default function AutoMessagesSettings({ settings, owner: isOwner, onSaved }: { settings: InboxSettings; owner: boolean; onSaved: () => Promise<void> }) {
  const toast = useActionToast()
  const owner = useCanWrite('whatsapp') && isOwner
  const [g, setG] = useState<Greeting>(settings.greeting ?? DEFAULT_INBOX_SETTINGS.greeting!)
  const [a, setA] = useState<Away>(settings.away ?? DEFAULT_INBOX_SETTINGS.away!)
  const [saving, setSaving] = useState(false)
  const error = autoMessagesError(g, a)
  const hasHours = !!settings.hours

  const save = async () => {
    setSaving(true)
    const r = await waApi('settings', 'PUT', { ...settings, greeting: { ...g, text: g.text.trim() }, away: { ...a, text: a.text.trim() } })
    setSaving(false)
    if (!r.ok) return void toast.error(r.error ?? 'Could not save')
    toast.success('Messages saved.')
    await onSaved()
  }

  return (
    <section className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">Greeting and away messages</h3>
      <p className="mt-0.5 text-xs text-foreground-muted">Sent automatically to customers from your WhatsApp number.</p>

      <div className="mt-3 space-y-5">
        <div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={g.enabled} disabled={!owner} onChange={e => setG(x => ({ ...x, enabled: e.target.checked }))} />
            <span className="min-w-0">
              <span className="block font-medium text-foreground">Greeting message</span>
              <span className="block text-xs text-foreground-muted">Sent to a new contact&apos;s first message, and again after a quiet spell.</span>
            </span>
          </label>
          <textarea aria-label="Greeting message text" className={`${inputCls} mt-2 min-h-20`} maxLength={1000} rows={3} value={g.text} disabled={!owner} onChange={e => setG(x => ({ ...x, text: e.target.value }))} />
          <p className="mt-1 text-right text-[11px] text-foreground-muted">{g.text.length}/1000</p>
          <div className="max-w-xs">
            <label htmlFor="wa-greet-days" className="block text-xs text-foreground-muted">Send again after this many days without messages (1 to 365)</label>
            <input id="wa-greet-days" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={g.idleDays} disabled={!owner} onChange={e => setG(x => ({ ...x, idleDays: num(e.target.value, 365) }))} />
          </div>
        </div>

        <div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={a.enabled} disabled={!owner} onChange={e => setA(x => ({ ...x, enabled: e.target.checked }))} />
            <span className="min-w-0">
              <span className="block font-medium text-foreground">Away message</span>
              <span className="block text-xs text-foreground-muted">Sent when a customer writes outside your business hours.</span>
            </span>
          </label>
          <textarea aria-label="Away message text" className={`${inputCls} mt-2 min-h-20`} maxLength={1000} rows={3} value={a.text} disabled={!owner} onChange={e => setA(x => ({ ...x, text: e.target.value }))} />
          <p className="mt-1 text-right text-[11px] text-foreground-muted">{a.text.length}/1000</p>
          <div className="max-w-xs">
            <label htmlFor="wa-away-hours" className="block text-xs text-foreground-muted">At most once every this many hours (1 to 168)</label>
            <input id="wa-away-hours" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={a.cooldownHours} disabled={!owner} onChange={e => setA(x => ({ ...x, cooldownHours: num(e.target.value, 168) }))} />
          </div>
          <p className={`mt-2 text-xs ${a.enabled && !hasHours ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-muted'}`}>
            It uses the business hours set under AI assistant above, and does nothing until they are set.
          </p>
        </div>
      </div>

      {error && owner && <p role="alert" className="mt-3 text-xs text-red-500">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!owner || saving || !!error} onClick={save}>{saving ? 'Saving…' : 'Save messages'}</button>
        {!owner && <span className="text-xs text-foreground-muted">Only the store owner can change these.</span>}
      </div>
    </section>
  )
}
