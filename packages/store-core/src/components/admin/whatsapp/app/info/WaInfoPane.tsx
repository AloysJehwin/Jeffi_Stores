'use client'

import { useCallback, useState } from 'react'
import { ArrowLeft, Bell, BellOff, ExternalLink, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import DateTimePicker from '@/components/ui/DateTimePicker'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import AssignMenu from '@/components/admin/support/AssignMenu'
import { OpsApiProvider, WHATSAPP_API } from '@/components/admin/support/ops-api'
import { Section } from '@/components/admin/support/ops-ui'
import SupportOpsPanel from '@/components/admin/support/SupportOpsPanel'
import type { SupportEvent, SupportSession } from '@/lib/support/types'
import { chatTitle, waApi } from '../api'
import WaAvatar from '../avatar'
import { useWaApp } from '../context'
import { useWaSubscribe } from '../events'
import LabelEditor from '../LabelEditor'
import { closeQuoteDraft, useQuoteDraft } from '../quote-draft-store'
import BlockContact from './BlockContact'
import WaCustomerTools from './WaCustomerTools'
import WaMediaTab from './WaMediaTab'
import WaOrderTools from './WaOrderTools'
import WaQuoteDraftPanel from './WaQuoteDraftPanel'

const IST_MS = 19_800_000
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })

/** Tomorrow 10:00 India time, as an ISO instant. */
export function tomorrowTenIst(now = new Date()): string {
  const ist = new Date(now.getTime() + IST_MS)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 10, 0, 0) - IST_MS).toISOString()
}

function ReminderControl({ chat, canWrite, onChatChange }: { chat: SupportSession; canWrite: boolean; onChatChange: (c: SupportSession) => void }) {
  const toast = useActionToast()
  const [custom, setCustom] = useState(false)
  const [when, setWhen] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const r = chat.reminder
  const due = !!r && new Date(r.at).getTime() <= Date.now()

  const put = async (at: string | null, text?: string) => {
    setBusy(true)
    const res = await waApi<{ chat: SupportSession }>(`chats/${chat.id}/reminder`, 'PUT', at ? { at, ...(text?.trim() ? { note: text.trim() } : {}) } : { at: null })
    setBusy(false)
    if (res.ok && res.data.chat) {
      onChatChange(res.data.chat)
      setCustom(false)
      setWhen('')
      setNote('')
      toast.success(at ? 'Reminder set' : 'Reminder cleared')
    } else toast.error(res.error ?? 'Could not save the reminder')
  }
  const quick = (hours: number) => put(new Date(Date.now() + hours * 3_600_000).toISOString())
  const opt = 'h-7 rounded-full border border-border-default px-2.5 text-xs text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'

  return (
    <div className="space-y-2">
      {r ? (
        <p className={`flex items-start gap-1.5 text-xs ${due ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-foreground-secondary'}`}>
          <Bell className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${due ? 'fill-amber-400' : ''}`} />
          <span className="min-w-0">
            {due ? 'Due ' : ''}
            {fmt(r.at)}
            {r.note ? ` · ${r.note}` : ''}
          </span>
        </p>
      ) : (
        <p className="text-xs text-foreground-muted">No reminder on this chat.</p>
      )}
      {canWrite && (
        <>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={opt} disabled={busy} onClick={() => quick(1)}>In 1 hour</button>
            <button type="button" className={opt} disabled={busy} onClick={() => quick(3)}>In 3 hours</button>
            <button type="button" className={opt} disabled={busy} onClick={() => put(tomorrowTenIst())}>Tomorrow 10:00</button>
            <button type="button" className={opt} aria-expanded={custom} onClick={() => setCustom(v => !v)}>Custom…</button>
            {r && (
              <button type="button" className={`${opt} inline-flex items-center gap-1`} disabled={busy} onClick={() => put(null)}>
                <BellOff className="h-3 w-3" /> Clear
              </button>
            )}
          </div>
          {custom && (
            <div className="space-y-2 rounded-lg bg-surface-secondary p-2.5">
              <DateTimePicker size="xs" value={when} onChange={setWhen} placeholder="Reminder time" className="block w-full" />
              <input value={note} onChange={e => setNote(e.target.value)} maxLength={300} aria-label="Reminder note" placeholder="Note (optional)" className="h-8 w-full rounded-lg border border-border-default bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
              <button type="button" disabled={busy || !when || Number.isNaN(new Date(when).getTime())} onClick={() => put(new Date(when).toISOString(), note)} className="h-8 rounded-lg bg-primary-500 px-3 text-xs font-medium text-white hover:bg-primary-600 disabled:opacity-50 whitespace-nowrap">
                Set reminder
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Beside a chat: the contact, labels, assignment, a reminder, the per-chat AI switch, then the customer and operations panel. */
export default function WaInfoPane({ chat, onClose, onChatChange }: { chat: SupportSession; onClose: () => void; onChatChange: (c: SupportSession) => void }) {
  const { settings, me } = useWaApp()
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const busAll = useWaSubscribe()
  const draft = useQuoteDraft()
  const [labelBusy, setLabelBusy] = useState(false)
  const subscribe = useCallback((fn: (e: SupportEvent) => void) => busAll(e => e.sessionId === chat.id && fn(e)), [busAll, chat.id])

  const patch = async (body: Record<string, unknown>, failure: string) => {
    const r = await waApi<{ chat: SupportSession }>(`chats/${chat.id}`, 'PATCH', body)
    if (r.ok && r.data.chat) onChatChange(r.data.chat)
    else toast.error(r.error ?? failure)
  }
  const setLabels = async (labels: string[]) => {
    setLabelBusy(true)
    await patch({ labels }, 'Could not save the labels')
    setLabelBusy(false)
  }

  const title = chatTitle(chat)
  const aiOn = chat.aiEnabled !== false
  return (
    <OpsApiProvider value={WHATSAPP_API}>
      <div className="relative flex h-full min-h-0 flex-col bg-surface">
        <div className="flex items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
          <button type="button" onClick={onClose} aria-label="Close contact info" className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
            <ArrowLeft className="h-5 w-5 lg:hidden" />
            <X className="hidden h-5 w-5 lg:block" />
          </button>
          <h2 className="text-base font-semibold text-foreground">Contact info</h2>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {draft && draft.chatId === chat.id && (
            <div className="border-b border-border-default">
              <WaQuoteDraftPanel chatId={draft.chatId} messageIds={draft.messageIds} onClose={closeQuoteDraft} />
            </div>
          )}

          <div className="flex flex-col items-center gap-1 border-b border-border-default px-4 py-5 text-center">
            <WaAvatar name={title} colorKey={chat.customer.phone ?? chat.id} size="lg" />
            <p className="mt-2 max-w-full truncate text-lg font-semibold text-foreground">{title}</p>
            {chat.customer.phone && chat.customer.name && <p className="text-sm text-foreground-muted">{chat.customer.phone}</p>}
            {chat.customer.id && (
              <a href={ap(`/admin/customers/${chat.customer.id}`)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
                Customer account <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <Section title="Labels" count={chat.labels?.length}>
            <LabelEditor labels={chat.labels ?? []} disabled={!canWrite || labelBusy} onChange={setLabels} />
          </Section>

          <Section title="Assigned to">
            <AssignMenu session={chat} me={me.adminId} canWrite={canWrite} onAssigned={onChatChange} />
          </Section>

          <Section title="Reminder">
            <ReminderControl chat={chat} canWrite={canWrite} onChatChange={onChatChange} />
          </Section>

          <Section title="AI suggestions">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={aiOn && settings.aiEnabled} disabled={!canWrite || !settings.aiEnabled} onChange={e => patch({ aiEnabled: e.target.checked }, 'Could not change the AI switch')} />
              <span className="min-w-0">
                <span className="block font-medium text-foreground">AI helps in this chat</span>
                <span className="block text-xs text-foreground-muted">
                  {settings.aiEnabled ? 'Suggests replies, products and quotation lines to your team. It never replies on its own unless you set a timer.' : 'AI suggestions are switched off for the whole store (WhatsApp settings).'}
                </span>
              </span>
            </label>
          </Section>

          <Section title="Media, docs and links" defaultOpen={false}>
            <WaMediaTab key={chat.id} chatId={chat.id} />
          </Section>

          <WaCustomerTools chat={chat} onChatChange={onChatChange} />
          <WaOrderTools chat={chat} onChatChange={onChatChange} />

          <SupportOpsPanel sessionId={chat.id} session={chat} subscribe={subscribe} />

          <BlockContact chat={chat} onChatChange={onChatChange} />
        </div>
      </div>
    </OpsApiProvider>
  )
}
