'use client'

import { useState } from 'react'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, btnGhost, btnPrimary, inputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from '@/lib/support/inbox-types'
import { waApi } from './api'
import AutoMessagesSettings from './AutoMessagesSettings'
import { BusinessProfileBlock, CatalogBlock } from './BusinessSections'
import { useWaApp } from './context'
import QuickRepliesManager from './QuickRepliesManager'

const TIME_SLOTS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
const timeOptions = (v: string) => (v && !TIME_SLOTS.includes(v) ? [...TIME_SLOTS, v].sort() : TIME_SLOTS).map(t => ({ value: t, label: t }))
const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
const qualityTone = (q: string | null): Tone => (q === 'GREEN' ? 'green' : q === 'YELLOW' ? 'amber' : q === 'RED' ? 'red' : 'muted')
const syncText = (v: string | null, noun: string) =>
  !v ? 'Not requested' : v === 'done' ? 'Imported' : v === 'requested' ? `Meta is sending ${noun}…` : v.startsWith('failed') ? `Could not request: ${v.slice(7).trim() || 'error'}` : v
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <span className="text-foreground-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-foreground">{children}</span>
    </div>
  )
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Slide-in settings panel over the chat list (not a modal): the connection, templates and the store's AI settings. */
export default function SettingsDrawer({ onClose }: { onClose: () => void }) {
  const { connection, settings, me, refresh } = useWaApp()
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const owner = canWrite && me.isOwner
  const c = connection.connected
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState<null | 'disconnect' | 'templates' | 'profile'>(null)

  const run = async (kind: 'disconnect' | 'templates' | 'profile') => {
    setBusy(kind)
    const r = await (kind === 'disconnect' ? waApi('connect', 'DELETE') : waApi(kind, 'POST'))
    setBusy(null)
    setConfirming(false)
    if (!r.ok) return void toast.error(r.error ?? 'Something went wrong')
    toast.success(kind === 'disconnect' ? 'WhatsApp number unlinked.' : kind === 'templates' ? 'Templates submitted. Meta reviews them, usually within minutes.' : 'Profile refreshed.')
    await refresh()
  }

  return (
    <div role="region" aria-label="WhatsApp settings" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label="Close settings" className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-base font-semibold text-foreground">Settings</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {c && (
          <Block title="Linked number" hint="Customers chat with you on this number.">
            <div>
              <Row label="Number">{c.number}</Row>
              <Row label="Verified name">{c.verifiedName ?? '-'}</Row>
              <Row label="Quality">{c.quality ? <Badge tone={qualityTone(c.quality)}>{c.quality.toLowerCase()}</Badge> : '-'}</Row>
              <Row label="Status">{c.status ? c.status.toLowerCase() : '-'}</Row>
              <Row label="Mode">{c.mode === 'coexistence' ? 'WhatsApp Business app + this page' : 'This page only (Cloud API)'}</Row>
              <Row label="Linked on">{fmtDate(c.connectedAt)}</Row>
              {c.mode === 'coexistence' && (
                <>
                  <Row label="Contacts">{syncText(c.sync.contacts, 'your contacts')}</Row>
                  <Row label="Chat history">{syncText(c.sync.history, 'your chats')}</Row>
                </>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btnGhost} disabled={!canWrite || !!busy} onClick={() => run('profile')}>
                {busy === 'profile' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh profile
              </button>
              {owner && !confirming && (
                <button type="button" className={`${btnGhost} !border-red-500/40 !text-red-600 dark:!text-red-400`} disabled={!!busy} onClick={() => setConfirming(true)}>
                  Disconnect
                </button>
              )}
            </div>
            {confirming && (
              <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-3 text-sm">
                <p className="text-foreground">Disconnect {c.number}? Chats stay here, but new messages stop arriving and your store goes back to the number assigned to it, if any.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="inline-flex h-control items-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap" disabled={!!busy} onClick={() => run('disconnect')}>
                    {busy === 'disconnect' ? 'Disconnecting…' : 'Yes, disconnect'}
                  </button>
                  <button type="button" className={btnGhost} disabled={!!busy} onClick={() => setConfirming(false)}>Keep it</button>
                </div>
              </div>
            )}
            {!owner && <p className="mt-3 text-xs text-foreground-muted">Only the store owner can link or unlink the number.</p>}
          </Block>
        )}

        {c && (
          <Block title="Message templates" hint="Needed to message customers after 24 hours of silence. Meta reviews each one.">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">{c.templates.approved} approved</Badge>
              <Badge tone="amber">{c.templates.pending} pending</Badge>
              <Badge tone={c.templates.rejected ? 'red' : 'muted'}>{c.templates.rejected} rejected</Badge>
            </div>
            {owner && (
              <button type="button" className={`${btnGhost} mt-3`} disabled={!!busy} onClick={() => run('templates')}>
                {busy === 'templates' ? 'Submitting…' : 'Resubmit templates'}
              </button>
            )}
          </Block>
        )}

        {c && <BusinessProfileBlock owner={owner} />}
        {c && <CatalogBlock owner={owner} />}

        <AiSettings key={JSON.stringify(settings)} settings={settings} owner={owner} onSaved={refresh} />
        <AutoMessagesSettings key={`auto:${JSON.stringify(settings)}`} settings={settings} owner={owner} onSaved={refresh} />
        <QuickRepliesManager />
      </div>
    </div>
  )
}

function AiSettings({ settings, owner, onSaved }: { settings: InboxSettings; owner: boolean; onSaved: () => Promise<void> }) {
  const toast = useActionToast()
  const [draft, setDraft] = useState(settings)
  const [pct, setPct] = useState(String(Math.round(settings.threshold * 100)))
  const [saving, setSaving] = useState(false)

  const hours = draft.hours
  const setHours = (h: InboxSettings['hours']) => setDraft(d => ({ ...d, hours: h }))
  const toggleDay = (day: number) => {
    if (!hours) return
    const days = hours.days.includes(day) ? hours.days.filter(d => d !== day) : [...hours.days, day]
    setHours({ ...hours, days: days.sort() })
  }
  const pctNum = Number(pct)
  const mins = draft.autoReplyAfterMinutes
  const valid = Number.isFinite(pctNum) && pctNum >= 50 && pctNum <= 99 && mins >= 1 && mins <= 1440 && (!hours || (hours.days.length > 0 && !!hours.start && !!hours.end)) && draft.followUpHours >= 0

  const save = async () => {
    setSaving(true)
    const r = await waApi('settings', 'PUT', { ...draft, threshold: pctNum / 100 })
    setSaving(false)
    if (!r.ok) return void toast.error(r.error ?? 'Could not save')
    toast.success('AI settings saved.')
    await onSaved()
  }

  return (
    <Block title="AI assistant" hint="The AI is a copilot for your team: it reads messages and suggests replies. It never answers a customer on its own unless a timer is set.">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.aiEnabled} disabled={!owner} onChange={e => setDraft(d => ({ ...d, aiEnabled: e.target.checked }))} />
        <span className="min-w-0">
          <span className="block font-medium text-foreground">AI suggestions</span>
          <span className="block text-xs text-foreground-muted">Read each message and suggest a reply, products and quotation lines to your team. Each chat can switch it off too.</span>
        </span>
      </label>

      <label className="mt-4 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.autoReply} disabled={!owner || !draft.aiEnabled} onChange={e => setDraft(d => ({ ...d, autoReply: e.target.checked }))} />
        <span className="min-w-0">
          <span className="block font-medium text-foreground">Let the AI answer when nobody replies</span>
          <span className="block text-xs text-foreground-muted">Off by default. When on, it is the default timer for new chats: if your team has not answered in the time below, the AI replies, but only to questions it is confident about. Your team can also set or cancel a timer on any chat.</span>
        </span>
      </label>

      <div className={`mt-4 space-y-4 ${draft.autoReply && draft.aiEnabled ? '' : 'opacity-60'}`}>
        <div className="max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-minutes">Wait this many minutes first (1 to 1440)</label>
          <input id="wa-minutes" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={mins} disabled={!owner} onChange={e => setDraft(d => ({ ...d, autoReplyAfterMinutes: Math.min(1440, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
        </div>
        <div className="max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-threshold">Confidence needed to answer (50 to 99%)</label>
          <input id="wa-threshold" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={pct} disabled={!owner} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 2))} />
          <p className="mt-1 text-xs text-foreground-muted">Higher means fewer, safer automatic answers.</p>
        </div>
        <div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-4 w-4" checked={!!hours} disabled={!owner} onChange={e => setHours(e.target.checked ? DEFAULT_INBOX_SETTINGS.hours : null)} />
            Only answer during business hours (India time)
          </label>
          {hours && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
                {DAYS.map(([d, label]) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={hours.days.includes(d)}
                    disabled={!owner}
                    onClick={() => toggleDay(d)}
                    className={`h-8 min-w-12 rounded-full border px-3 text-xs font-medium disabled:opacity-60 ${hours.days.includes(d) ? 'border-primary-500 bg-primary-500/10 text-foreground' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <AdminSelect sm className="w-28" ariaLabel="From" value={hours.start} disabled={!owner} onChange={v => setHours({ ...hours, start: v })} options={timeOptions(hours.start)} />
                <span className="text-foreground-muted">to</span>
                <AdminSelect sm className="w-28" ariaLabel="Until" value={hours.end} disabled={!owner} onChange={v => setHours({ ...hours, end: v })} options={timeOptions(hours.end)} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 max-w-xs">
        <label className="block text-xs text-foreground-muted" htmlFor="wa-followup">Suggest a follow-up on unanswered quotations after (hours, 0 = off)</label>
        <input id="wa-followup" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={draft.followUpHours} disabled={!owner} onChange={e => setDraft(d => ({ ...d, followUpHours: Math.min(336, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!owner || saving || !valid} onClick={save}>{saving ? 'Saving…' : 'Save AI settings'}</button>
        {!owner && <span className="text-xs text-foreground-muted">Only the store owner can change these.</span>}
      </div>
    </Block>
  )
}
