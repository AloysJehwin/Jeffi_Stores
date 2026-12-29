'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarPlus, Video, X } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import DateTimePicker from '@/components/ui/DateTimePicker'
import Popover from '@/components/ui/Popover'
import { MemberAvatar } from './TeamAvatar'
import { softField, type MemberLite } from './shared'

export interface MeetingFormProps {
  apiBase: string
  channelId?: string | null
  /** Google is connected: the meeting becomes a Calendar event with a Meet link. */
  googleConnected: boolean
  /** Shown above the attendee picker, e.g. who is invited already. */
  inviteHint?: string
  /** Teammates already in the invite. */
  invite?: MemberLite[]
  onCreated: () => void
  onCancel: () => void
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DURATIONS = [15, 30, 45, 60, 90, 120]

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground-secondary">{label}</p>
      {children}
    </div>
  )
}

// Inline, not a modal. The attendee picker is a combobox: type, arrows, Enter.
export default function MeetingForm({ apiBase, channelId, googleConnected, inviteHint, invite, onCreated, onCancel }: MeetingFormProps) {
  const toast = useActionToast()
  const peopleBox = useRef<HTMLDivElement>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [minutes, setMinutes] = useState(30)
  const [meet, setMeet] = useState(true)
  const [people, setPeople] = useState<MemberLite[]>([])
  const [me, setMe] = useState('')
  const [chosen, setChosen] = useState<MemberLite[]>(invite ?? [])
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api<{ members: MemberLite[]; me: string }>(`${apiBase}/members`).then(r => {
      if (!r.ok) return
      setPeople(r.data.members)
      setMe(r.data.me)
    })
  }, [apiBase])

  const typed = q.trim()
  const matches = people.filter(p => p.adminId !== me && !chosen.some(c => c.adminId === p.adminId) && p.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 6)
  const emailOnly = EMAIL.test(typed) && !people.some(p => p.email === typed)

  const add = (p: MemberLite) => {
    setChosen(c => [...c, p])
    setQ('')
    setHi(0)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (matches.length) setHi(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (matches[hi]) add(matches[hi])
      else if (emailOnly) add({ adminId: '', name: typed, email: typed })
    } else if (e.key === 'Backspace' && !q) setChosen(c => c.slice(0, -1))
  }

  const save = async () => {
    const start = new Date(startsAt)
    setBusy(true)
    const r = await api(`${apiBase}/meetings`, {
      method: 'POST',
      json: {
        title,
        description: description || null,
        startsAt: start.toISOString(),
        endsAt: new Date(+start + minutes * 60_000).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        channelId: channelId ?? null,
        attendeeAdminIds: chosen.filter(c => c.adminId).map(c => c.adminId),
        extraEmails: chosen.filter(c => !c.adminId).map(c => c.email),
        meet,
      },
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not schedule')
    toast.success(googleConnected ? 'Meeting scheduled, invites sent by Google' : 'Meeting saved')
    onCreated()
  }

  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save() }}>
      <Field label="Title">
        <input aria-label="Title" className={softField} placeholder="Weekly sync" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Field label="Starts">
          <DateTimePicker size="sm" value={startsAt} onChange={setStartsAt} />
        </Field>
        <Field label="Length">
          <AdminSelect sm ariaLabel="Length" value={String(minutes)} onChange={v => setMinutes(Number(v))} options={DURATIONS.map(d => ({ value: String(d), label: `${d} min` }))} />
        </Field>
      </div>
      {googleConnected ? (
        <label className="flex items-center gap-2.5 rounded-lg bg-surface-secondary px-3 py-2 text-sm text-foreground">
          <Video className="h-4 w-4 text-primary-600 dark:text-primary-400" aria-hidden />
          <span className="flex-1">Add a Meet link</span>
          <input type="checkbox" checked={meet} onChange={e => setMeet(e.target.checked)} className="h-4 w-4 accent-primary-500" />
        </label>
      ) : (
        <p className="rounded-lg bg-surface-secondary px-3 py-2 text-xs text-foreground-muted">Connect Google (under Meetings) to send calendar invites with a Meet link. Until then the meeting is saved here only.</p>
      )}
      <Field label="Attendees">
        {inviteHint && <p className="text-[11px] text-foreground-muted">{inviteHint}</p>}
        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 max-md:mb-2 max-md:gap-y-2">
            {chosen.map(c => (
              <li key={c.adminId || c.email}>
                <button type="button" aria-label={`Remove ${c.name}`} onClick={() => setChosen(x => x.filter(y => y !== c))} className="inline-flex h-7 max-md:relative max-md:hit-44 items-center gap-1.5 rounded-full bg-primary-500/10 ps-1 pe-2 text-xs font-medium text-primary-700 hover:bg-primary-500/20 dark:text-primary-300">
                  <MemberAvatar name={c.name} id={c.adminId || c.email || c.name} size="xs" />
                  <span className="max-w-[10rem] truncate">{c.name}</span>
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div ref={peopleBox}>
          <input role="combobox" aria-expanded={!!typed && matches.length > 0} aria-controls="meeting-people" aria-label="Attendees" className={softField} placeholder="Add teammates, or type an email and press Enter" value={q} onChange={e => { setQ(e.target.value); setHi(0) }} onKeyDown={onKey} />
          {typed && (
            <Popover as="ul" open anchor={peopleBox} placement="bottom-start" sameWidth id="meeting-people" role="listbox" aria-label="Matching teammates" className="max-h-56 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated py-1 shadow-xl">
              {matches.map((p, i) => (
                <li key={p.adminId} role="option" aria-selected={i === hi}>
                  <button type="button" className={`flex w-full items-center gap-2 px-3 py-1.5 max-md:min-h-control text-start text-sm text-foreground ${i === hi ? 'bg-surface-secondary' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => add(p)}>
                    <MemberAvatar name={p.name} id={p.adminId} online={p.online} size="xs" />
                    {p.name}
                  </button>
                </li>
              ))}
              {emailOnly && !matches.length && <li className="px-3 py-1.5 text-xs text-foreground-muted">Press Enter to invite {typed}</li>}
              {!matches.length && !emailOnly && <li className="px-3 py-1.5 text-xs text-foreground-muted">No match</li>}
            </Popover>
          )}
        </div>
      </Field>
      <Field label="Agenda">
        <AIEnrichButton fieldLabel="Meeting agenda" value={description} onChange={setDescription} scope="settings:write" endpoint={apiBase.startsWith('/api/controller/') ? controllerEnrichEndpoint('collab') : undefined} literal format="plain" multiline write context={`Agenda of a team meeting${title.trim() ? ` titled "${title.trim()}"` : ''}, sent with the calendar invite: a few short points.`}>
          <textarea aria-label="Description" className={`${softField} h-auto py-2 pe-9`} rows={3} placeholder="Optional" value={description} onChange={e => setDescription(e.target.value)} />
        </AIEnrichButton>
      </Field>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !title.trim() || !startsAt} className="inline-flex h-9 max-md:h-control flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-500 text-sm font-semibold text-white hover:bg-primary-600 disabled:opacity-50">
          <CalendarPlus className="h-4 w-4" aria-hidden /> Schedule
        </button>
        <button type="button" onClick={onCancel} className="inline-flex h-9 max-md:h-control items-center rounded-lg px-4 text-sm font-medium text-foreground-secondary hover:bg-surface-secondary">
          Cancel
        </button>
      </div>
    </form>
  )
}
