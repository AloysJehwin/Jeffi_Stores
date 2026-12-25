'use client'

import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import type { ChannelRow } from './hooks'
import type { ThreadMessage } from './MessageBubble'
import PaneHeader from './PaneHeader'
import { ChannelAvatar, MemberAvatar } from './TeamAvatar'
import { softField, type DirectoryMember } from './shared'

const MAX = 10

interface Target {
  key: string
  label: string
  sub: string
  channel?: ChannelRow
  adminId?: string
}

/** Forward a message to up to ten chats or people, with an optional note. Lives in the right pane. */
export default function ForwardPane({ apiBase, message, channels, people, me, onBack, onClose, onDone }: { apiBase: string; message: ThreadMessage; channels: ChannelRow[]; people: DirectoryMember[]; me: string; onBack: () => void; onClose: () => void; onDone: (channelIds: string[]) => void }) {
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const targets = useMemo<Target[]>(() => {
    const withDm = new Set(channels.filter(c => c.kind === 'dm').flatMap(c => (c.members ?? []).map(m => m.adminId)))
    const chats = channels.map(c => ({ key: `c:${c.id}`, label: c.name, sub: c.kind === 'dm' ? 'Direct message' : 'Group', channel: c }))
    const rest = people.filter(p => p.adminId !== me && !withDm.has(p.adminId)).map(p => ({ key: `a:${p.adminId}`, label: p.name, sub: p.email || 'Teammate', adminId: p.adminId }))
    return [...chats, ...rest]
  }, [channels, people, me])
  const shown = targets.filter(t => !q.trim() || `${t.label} ${t.sub}`.toLowerCase().includes(q.trim().toLowerCase()))
  const full = chosen.length >= MAX

  const toggle = (key: string) => setChosen(list => (list.includes(key) ? list.filter(k => k !== key) : list.length >= MAX ? list : [...list, key]))

  const send = async () => {
    setBusy(true)
    const channelIds = chosen.filter(k => k.startsWith('c:')).map(k => k.slice(2))
    const adminIds = chosen.filter(k => k.startsWith('a:')).map(k => k.slice(2))
    const r = await api<{ channelIds: string[] }>(`${apiBase}/messages/${message.id}/forward`, { method: 'POST', json: { channelIds, adminIds, ...(note.trim() ? { note: note.trim() } : {}) } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not forward')
    toast.success(chosen.length === 1 ? 'Message forwarded' : `Forwarded to ${chosen.length} chats`)
    onDone(r.data.channelIds ?? channelIds)
  }

  const preview = message.body.trim() || message.attachments?.[0]?.name || (message.records?.length ? 'A shared record' : 'Message')

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <PaneHeader title="Forward message" subtitle={`Choose up to ${MAX}`} onBack={onBack} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-3 p-4">
          <blockquote className="rounded-lg border-s-2 border-violet-400 bg-surface-secondary px-3 py-2">
            <p className="text-[11px] font-semibold text-foreground-secondary">{message.authorName}</p>
            <p className="line-clamp-3 break-words text-sm text-foreground">{preview}</p>
          </blockquote>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
            <input aria-label="Search chats and people" placeholder="Search chats and people" value={q} onChange={e => setQ(e.target.value)} className={`${softField} ps-9`} />
          </div>
          <ul aria-label="Send to" className="max-h-72 overflow-y-auto rounded-lg border border-border-default">
            {shown.map(t => {
              const on = chosen.includes(t.key)
              return (
                <li key={t.key} className="border-b border-border-default/50 last:border-0">
                  <button type="button" role="checkbox" aria-checked={on} aria-label={t.label} disabled={!on && full} onClick={() => toggle(t.key)} className="flex w-full items-center gap-2.5 px-2.5 py-2 max-md:min-h-control text-start hover:bg-surface-secondary disabled:opacity-50">
                    {t.channel ? <ChannelAvatar channel={t.channel} me={me} size="sm" /> : <MemberAvatar name={t.label} id={t.adminId!} size="sm" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{t.label}</span>
                      <span className="block truncate text-[11px] text-foreground-muted">{t.sub}</span>
                    </span>
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${on ? 'border-primary-500 bg-primary-500 text-white' : 'border-border-secondary'}`}>{on && <Check className="h-3.5 w-3.5" aria-hidden />}</span>
                  </button>
                </li>
              )
            })}
            {!shown.length && <li className="px-3 py-3 text-xs text-foreground-muted">No chats or people match.</li>}
          </ul>
          <FormField label="Add a note (optional)" htmlFor="forward-note">
            <TextArea id="forward-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
          </FormField>
        </div>
      </div>
      <div className="shrink-0 border-t border-border-default p-3">
        <FormButton type="button" className="w-full" disabled={!chosen.length} pending={busy} pendingLabel="Sending" onClick={() => void send()}>
          {chosen.length ? `Send to ${chosen.length}` : 'Send'}
        </FormButton>
      </div>
    </div>
  )
}
