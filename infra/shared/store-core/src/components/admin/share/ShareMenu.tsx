'use client'

import { useEffect, useRef, useState } from 'react'
import { Link2, Mail, MessageCircle, QrCode, Send, Share, Share2, Smartphone } from 'lucide-react'
import QRCode from 'qrcode'
import { api } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import Popover from '@/components/ui/Popover'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import type { RecordRef } from '@/lib/team-hub/types'
import { useShareConfig } from './ShareProvider'
import { sharedLink, useHeaderShare } from './page-link'
import CreateTaskButton, { canLinkTask } from '../tasks/CreateTaskButton'

export interface ShareMenuProps {
  /** What is shared; defaults to document.title when the menu opens. */
  title?: string
  /** When set, Team hub posts the record card instead of a link. */
  record?: RecordRef
  /** Defaults to window.location.href when the menu opens (keeps a list's filters). */
  url?: string
  className?: string
  /** Offer Create task even without a linkable record (detail pages of things tasks can't link to). */
  task?: boolean
}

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

const baseBtn = 'control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground'
const round = 'inline-flex h-10 max-md:h-control w-10 max-md:w-control items-center justify-center rounded-full border border-border-default bg-surface-secondary text-foreground-muted transition-colors hover:bg-surface-elevated hover:text-foreground'

/** Share icon button for a page header: Team hub, copy link, and WhatsApp/Email/Telegram/SMS/QR/device sheet. Renders only inside a ShareProvider.
 *  On a record page (or with `task`) a Create task button sits before it. */
export default function ShareMenu(props: ShareMenuProps) {
  const cfg = useShareConfig()
  // Checked before any other hook, so pages rendered outside the admin shell never touch them.
  if (!cfg) return null
  const withTask = cfg.tasks && (props.task || (props.record && canLinkTask(props.record.kind)))
  return (
    <>
      {withTask && <CreateTaskButton record={props.record} title={props.title} className={props.className} />}
      <Menu {...props} teamBase={cfg.teamBase} />
    </>
  )
}

function Menu({ title: titleProp, record, url: urlProp, className = '', teamBase }: ShareMenuProps & { teamBase: string | null }) {
  const canTeam = useHasScope('team_hub:write') && !!teamBase
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [what, setWhat] = useState({ title: '', url: '' })
  const [chats, setChats] = useState<Chat[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [me, setMe] = useState('')
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState<string | null>(null)
  const [showQr, setShowQr] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const base = teamBase ?? ''
  useHeaderShare(!urlProp)

  const toggle = () => {
    if (!open) {
      setWhat({ title: titleProp ?? document.title, url: urlProp ?? sharedLink() ?? window.location.href })
      setShowQr(false)
      setQr(null)
    }
    setOpen(o => !o)
  }


  // Who can be sent to, fetched when first opened.
  useEffect(() => {
    if (!open || chats || !canTeam) return
    let live = true
    void Promise.all([api<{ channels: Chat[] }>(`${base}/channels`), api<{ members: Person[]; me: string }>(`${base}/members`)]).then(([c, m]) => {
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
  }, [open, chats, canTeam, base])

  // QR drawn on demand.
  useEffect(() => {
    if (!open || !showQr || !what.url) return
    let live = true
    QRCode.toDataURL(what.url, { margin: 1, width: 180 }).then(d => live && setQr(d), () => live && setQr(null))
    return () => {
      live = false
    }
  }, [open, showQr, what.url])

  const withDm = new Set((chats ?? []).filter(c => c.kind === 'dm').flatMap(c => (c.members ?? []).map(m => m.adminId)))
  const options = [
    ...(chats ?? []).map(c => ({ value: `channel:${c.id}`, label: c.kind === 'dm' ? c.members?.find(m => m.adminId !== me)?.name ?? c.name : c.name, group: 'Chats' })),
    ...people.filter(p => p.adminId !== me && !withDm.has(p.adminId)).map(p => ({ value: `admin:${p.adminId}`, label: p.name, group: 'People' })),
  ]

  const send = async () => {
    const [kind, id] = target.split(':')
    setBusy(true)
    const payload = record ? { record } : { link: { url: what.url, title: what.title } }
    const r = await api<{ channelId: string }>(`${base}/share`, { method: 'POST', json: { ...payload, ...(kind === 'channel' ? { channelId: id } : { adminId: id }), ...(note.trim() ? { note: note.trim() } : {}) } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not share')
    const name = options.find(o => o.value === target)?.label ?? 'the chat'
    const href = ap(`/admin/team-hub?tab=chat&channel=${r.data.channelId}`)
    toast.success(`Shared with ${name}`, { action: { label: 'Open chat', onClick: () => window.location.assign(href) } })
    setOpen(false)
    setTarget('')
    setNote('')
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(what.url)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = what.url
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    toast.success('Link copied')
  }

  const text = encodeURIComponent(`${what.title}\n${what.url}`)
  const out = [
    { label: 'WhatsApp', href: `https://wa.me/?text=${text}`, icon: MessageCircle, blank: true },
    { label: 'Email', href: `mailto:?subject=${encodeURIComponent(what.title)}&body=${encodeURIComponent(what.url)}`, icon: Mail, blank: false },
    { label: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(what.url)}&text=${encodeURIComponent(what.title)}`, icon: Send, blank: true },
    { label: 'SMS', href: `sms:?&body=${text}`, icon: Smartphone, blank: false },
  ]
  const canNative = typeof navigator !== 'undefined' && !!navigator.share
  const native = async () => {
    try {
      await navigator.share({ title: what.title, url: what.url })
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast.error('Could not share')
    }
  }

  return (
    <>
      <button ref={btn} type="button" title="Share" aria-label="Share" aria-haspopup="dialog" aria-expanded={open} onClick={toggle} className={`${baseBtn} ${className}`}>
        <Share2 className="h-4 w-4" aria-hidden />
      </button>
      <Popover open={open} anchor={btn} placement="bottom-end" fit zIndex={60} onDismiss={r => {
          setOpen(false)
          if (r === 'escape') btn.current?.focus()
        }} role="dialog" aria-label="Share" className="w-[340px] max-w-[calc(100vw-16px)] space-y-3 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-4 shadow-xl">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Share</h2>
              <p className="truncate text-xs text-foreground-muted">{what.title}</p>
            </div>
            {canTeam && (
              <div className="space-y-3 border-b border-border-default pb-3">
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
              </div>
            )}
            <button type="button" onClick={() => void copy()} className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-elevated">
              <Link2 className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
              <span className="shrink-0 font-medium">Copy link</span>
              <span className="min-w-0 flex-1 truncate text-xs text-foreground-muted">{what.url}</span>
            </button>
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground-muted">Share outside</p>
              <div className="flex flex-wrap gap-2">
                {out.map(o => (
                  <a key={o.label} href={o.href} aria-label={o.label} title={o.label} className={round} {...(o.blank ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                    <o.icon className="h-4 w-4" aria-hidden />
                  </a>
                ))}
                <button type="button" aria-label="QR code" title="QR code" aria-pressed={showQr} onClick={() => setShowQr(v => !v)} className={round}>
                  <QrCode className="h-4 w-4" aria-hidden />
                </button>
                {canNative && (
                  <button type="button" aria-label="More…" title="More…" onClick={() => void native()} className={round}>
                    <Share className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
              {showQr && (
                <div className="flex flex-col items-center gap-2 rounded-lg bg-white p-2">
                  {qr ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={qr} alt="QR code for this link" width={180} height={180} />
                      <a href={qr} download="share-qr.png" className="text-xs font-medium text-primary-600 underline">
                        Download
                      </a>
                    </>
                  ) : (
                    <span className="p-6 text-xs text-foreground-muted">Loading</span>
                  )}
                </div>
              )}
            </div>
            <p className="text-[11px] text-foreground-muted">People outside your team need to sign in to open admin links.</p>
      </Popover>
    </>
  )
}
