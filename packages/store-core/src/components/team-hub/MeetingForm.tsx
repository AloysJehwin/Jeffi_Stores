'use client'

import { useEffect, useState } from 'react'
import { api, btnGhost, btnPrimary, useActionToast } from '@/components/admin/kit'
import { fieldCls, type MemberLite } from './shared'

export interface MeetingFormProps {
  apiBase: string
  channelId?: string | null
  /** Google is connected: the meeting becomes a Calendar event with a Meet link. */
  googleConnected: boolean
  onCreated: () => void
  onCancel: () => void
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DURATIONS = [15, 30, 45, 60, 90, 120]

// Inline, not a modal. The attendee picker is a combobox: type, arrows, Enter.
export default function MeetingForm({ apiBase, channelId, googleConnected, onCreated, onCancel }: MeetingFormProps) {
  const toast = useActionToast()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [minutes, setMinutes] = useState(30)
  const [meet, setMeet] = useState(true)
  const [people, setPeople] = useState<MemberLite[]>([])
  const [me, setMe] = useState('')
  const [chosen, setChosen] = useState<MemberLite[]>([])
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
    <form className="space-y-3 rounded-lg border border-border-default p-3" onSubmit={e => { e.preventDefault(); void save() }}>
      <input aria-label="Title" className={fieldCls} placeholder="Meeting title" value={title} onChange={e => setTitle(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <input aria-label="Starts" type="datetime-local" className={`${fieldCls} w-auto`} value={startsAt} onChange={e => setStartsAt(e.target.value)} />
        <select aria-label="Length" className={`${fieldCls} w-auto`} value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
          {DURATIONS.map(d => <option key={d} value={d}>{d} min</option>)}
        </select>
        {googleConnected && (
          <label className="flex h-control items-center gap-2 text-sm">
            <input type="checkbox" checked={meet} onChange={e => setMeet(e.target.checked)} /> Add a Meet link
          </label>
        )}
      </div>
      <div className="space-y-1">
        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {chosen.map(c => (
              <li key={c.adminId || c.email}>
                <button type="button" className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs" aria-label={`Remove ${c.name}`} onClick={() => setChosen(x => x.filter(y => y !== c))}>{c.name} x</button>
              </li>
            ))}
          </ul>
        )}
        <input role="combobox" aria-expanded={matches.length > 0} aria-controls="meeting-people" aria-label="Attendees" className={fieldCls} placeholder="Add teammates, or type an email and press Enter" value={q} onChange={e => { setQ(e.target.value); setHi(0) }} onKeyDown={onKey} />
        {typed && (
          <ul id="meeting-people" role="listbox" aria-label="Matching teammates" className="rounded-lg border border-border-default">
            {matches.map((p, i) => (
              <li key={p.adminId} role="option" aria-selected={i === hi}>
                <button type="button" className={`block w-full px-3 py-1.5 text-left text-sm ${i === hi ? 'bg-surface-secondary' : ''}`} onClick={() => add(p)}>{p.name}</button>
              </li>
            ))}
            {emailOnly && !matches.length && <li className="px-3 py-1.5 text-xs text-foreground-muted">Press Enter to invite {typed}</li>}
            {!matches.length && !emailOnly && <li className="px-3 py-1.5 text-xs text-foreground-muted">No match</li>}
          </ul>
        )}
      </div>
      <textarea aria-label="Description" className={`${fieldCls} h-auto`} rows={2} placeholder="Agenda (optional)" value={description} onChange={e => setDescription(e.target.value)} />
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={busy || !title.trim() || !startsAt}>Schedule</button>
        <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
