'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Share2 } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import { portalRoot } from '@/lib/shared/portal-root'
import type { RecordRef } from '@/lib/team-hub/types'

const BASE = '/api/admin/team-hub'

interface Chat {
  id: string
  kind: 'dm' | 'group'
  name: string
  members?: { adminId: string; name: string }[]
}
interface Person {
  adminId: string
  name: string
}

const baseBtn = 'control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground max-md:h-11 max-md:!w-11'

/** An icon button for a record's header: sends the record to a chat or a teammate in Team hub. Hidden without team_hub:write. */
export default function ShareToTeamHub({ record, className = '' }: { record: RecordRef; className?: string }) {
  const allowed = useHasScope('team_hub:write')
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [chats, setChats] = useState<Chat[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [me, setMe] = useState('')
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      const t = e.target as Element
      if (pop.current?.contains(t) || btn.current?.contains(t) || t.closest?.('[data-adminselect-dropdown]')) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-adminselect-dropdown]')) {
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  // Who can be sent to, fetched when first opened.
  useEffect(() => {
    if (!open || chats) return
    let live = true
    void Promise.all([api<{ channels: Chat[] }>(`${BASE}/channels`), api<{ members: Person[]; me: string }>(`${BASE}/members`)]).then(([c, m]) => {
      if (!live) return
      setChats(c.ok ? c.data.channels ?? [] : [])
      if (m.ok) {
        setPeople(m.data.members ?? [])
        setMe(m.data.me ?? '')
      }
    })
    return () => {
      live = false
    }
  }, [open, chats])

  if (!allowed) return null

  const withDm = new Set((chats ?? []).filter(c => c.kind === 'dm').flatMap(c => (c.members ?? []).map(m => m.adminId)))
  const options = [
    ...(chats ?? []).map(c => ({ value: `channel:${c.id}`, label: c.kind === 'dm' ? c.members?.find(m => m.adminId !== me)?.name ?? c.name : c.name, group: 'Chats' })),
    ...people.filter(p => p.adminId !== me && !withDm.has(p.adminId)).map(p => ({ value: `admin:${p.adminId}`, label: p.name, group: 'People' })),
  ]

  const send = async () => {
    const [kind, id] = target.split(':')
    setBusy(true)
    const r = await api<{ channelId: string }>(`${BASE}/share`, { method: 'POST', json: { record, ...(kind === 'channel' ? { channelId: id } : { adminId: id }), ...(note.trim() ? { note: note.trim() } : {}) } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not share')
    const name = options.find(o => o.value === target)?.label ?? 'the chat'
    const href = ap(`/admin/team-hub?tab=chat&channel=${r.data.channelId}`)
    toast.success(`Shared with ${name}`, { action: { label: 'Open chat', onClick: () => window.location.assign(href) } })
    setOpen(false)
    setTarget('')
    setNote('')
  }

  return (
    <>
      <button ref={btn} type="button" title="Share to Team hub" aria-label="Share to Team hub" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)} className={`${baseBtn} ${className}`}>
        <Share2 className="h-4 w-4" aria-hidden />
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={pop} role="dialog" aria-label="Share to Team hub" style={{ position: 'fixed', top: pos.top, right: pos.right, width: 320, maxWidth: 'calc(100vw - 2rem)' }} className="z-[60] space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 shadow-xl">
            <h2 className="text-sm font-semibold text-foreground">Share to Team hub</h2>
            <FormField label="Send to" htmlFor="share-target">
              <AdminSelect id="share-target" ariaLabel="Send to" value={target} onChange={setTarget} placeholder={chats ? 'Choose a chat or person' : 'Loading'} options={options} />
            </FormField>
            <FormField label="Note (optional)" htmlFor="share-note">
              <TextArea id="share-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
            </FormField>
            <div className="flex justify-end">
              <FormButton type="button" disabled={!target} pending={busy} pendingLabel="Sending" onClick={() => void send()}>
                Send
              </FormButton>
            </div>
          </div>,
          portalRoot()
        )}
    </>
  )
}
