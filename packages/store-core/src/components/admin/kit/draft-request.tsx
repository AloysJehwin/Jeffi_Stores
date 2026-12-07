'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { expiresIn, timeAgo, type DraftRequestStatus, type DraftRequestView } from '@/lib/client/draft-lock-client'
import { badgeCls, type Tone } from './tones'
import { TextArea } from './form'

// Asking for a draft someone else holds, and answering: the note dropdown, the holder's list and
// the requester's controls. Rendered by the lock banner, the drafts table, the bell and My drafts.

const sizes = { sm: 'control-sm text-xs', md: 'control-md' }
const ghostCls = (size: 'sm' | 'md') =>
  `${sizes[size]} inline-flex items-center border border-border-secondary bg-surface text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed`
const accentCls = (size: 'sm' | 'md') =>
  `${sizes[size]} inline-flex items-center border border-accent-500/40 bg-accent-500/10 font-semibold text-accent-500 hover:bg-accent-500/20 transition-colors disabled:opacity-50`

export interface NoteDropdownProps {
  label: string
  /** Heading inside the panel. */
  title?: string
  placeholder?: string
  submitLabel?: string
  /** Resolve true to close the panel. */
  onSubmit: (note: string) => Promise<boolean> | boolean
  disabled?: boolean
  size?: 'sm' | 'md'
  tone?: 'ghost' | 'accent'
  align?: 'left' | 'right'
}

/** Outside-click handlers of other popovers (the bell) skip clicks inside this panel. */
export const NOTE_PANEL_ATTR = 'data-note-panel'

/**
 * A button with an attached panel: an optional note (500 chars) and a submit. The panel is
 * fixed to the button through a portal, so a scrolling table or the bell does not clip it.
 */
export function NoteDropdown({ label, title, placeholder, submitLabel, onSubmit, disabled, size = 'md', tone = 'ghost', align = 'right' }: NoteDropdownProps) {
  const t = useTranslations('admin.kit')
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const open = !!pos

  useEffect(() => {
    if (!open) return
    const inside = (t: EventTarget | null) => !!t && (btn.current?.contains(t as Node) || panel.current?.contains(t as Node))
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target)) setPos(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setPos(null)
        btn.current?.focus()
      }
    }
    const onMove = (e: Event) => {
      if (!inside(e.target)) setPos(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open])

  const toggle = () => {
    if (open || !btn.current) return setPos(null)
    const r = btn.current.getBoundingClientRect()
    // Kept on screen: the panel is w-72 (288px) and about 200px tall.
    const room = Math.max(8, window.innerWidth - Math.min(288, window.innerWidth - 16) - 8)
    const clamp = (v: number) => Math.max(8, Math.min(v, room))
    const y = window.innerHeight - r.bottom < 220 && r.top > 220 ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }
    setPos(align === 'right' ? { ...y, right: clamp(window.innerWidth - r.right) } : { ...y, left: clamp(r.left) })
  }

  const send = async () => {
    setSending(true)
    try {
      if (await onSubmit(note.trim())) {
        setPos(null)
        setNote('')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={tone === 'accent' ? accentCls(size) : ghostCls(size)}
        disabled={disabled}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        {label}
      </button>
      {pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panel}
            id={id}
            {...{ [NOTE_PANEL_ATTR]: '' }}
            role="dialog"
            aria-label={title ?? label}
            style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, left: pos.left, right: pos.right, zIndex: 10001 }}
            className="w-72 max-w-[calc(100vw-1rem)] space-y-2 rounded-lg border border-border-default bg-surface-elevated p-3 text-left text-sm shadow-xl"
          >
            {title && <p className="text-xs font-semibold text-foreground">{title}</p>}
            <TextArea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              autoFocus
              placeholder={placeholder ?? t('draftRequest.notePlaceholder')}
              aria-label={title ?? label}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
              }}
              className="resize-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button type="button" className={ghostCls('sm')} onClick={() => setPos(null)}>
                {t('draftRequest.cancel')}
              </button>
              <button type="button" className={accentCls('sm')} disabled={sending || disabled} onClick={() => void send()}>
                {sending ? t('draftRequest.sending') : (submitLabel ?? label)}
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

const STATUS_TONE: Record<DraftRequestStatus, Tone> = {
  pending: 'amber',
  approved: 'green',
  declined: 'red',
  cancelled: 'muted',
  expired: 'muted',
  superseded: 'muted',
}

export function DraftRequestStatusBadge({ status }: { status: DraftRequestStatus }) {
  const t = useTranslations('admin.kit')
  const known = status in STATUS_TONE ? status : 'pending'
  return <span className={badgeCls(STATUS_TONE[known])}>{t(`draftRequest.status.${known}`)}</span> // i18n-keys: admin.kit.draftRequest.status.*
}

export interface IncomingRequestsProps {
  requests: DraftRequestView[]
  busy?: boolean
  onApprove: (id: string) => Promise<boolean> | boolean
  onDecline: (id: string, response: string) => Promise<boolean> | boolean
  size?: 'sm' | 'md'
}

/** The holder's pending requests, each with Approve (saves and hands over) and Decline (optional reply). */
export function IncomingRequests({ requests, busy, onApprove, onDecline, size = 'md' }: IncomingRequestsProps) {
  const t = useTranslations('admin.kit')
  if (!requests.length) return null
  return (
    <ul className="space-y-2">
      {requests.map(r => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 break-words text-foreground-secondary">
            {t.rich('draftRequest.asked', {
              name: r.requesterName ?? t('draftRequest.anAdmin'),
              ago: timeAgo(r.createdAt),
              b: c => <span className="font-semibold text-foreground">{c}</span>,
            })}
            <span className="text-foreground-muted"> · {expiresIn(r.expiresAt, t)}</span>
            {r.message && <p className="mt-0.5 break-words text-foreground-muted">“{r.message}”</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className={accentCls(size)} disabled={busy} onClick={() => void onApprove(r.id)} title={t('draftRequest.approveHint')}>
              {t('draftRequest.approve')}
            </button>
            <NoteDropdown
              label={t('draftRequest.decline')}
              title={r.requesterName ? t('draftRequest.declineTitle', { name: r.requesterName }) : t('draftRequest.declineThisRequest')}
              placeholder={t('draftRequest.replyPlaceholder')}
              size={size}
              disabled={busy}
              onSubmit={note => onDecline(r.id, note)}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

export interface RequestControlsProps {
  mine: DraftRequestView | null
  holderName?: string | null
  busy?: boolean
  onRequest: (message: string) => Promise<boolean> | boolean
  onCancel: () => Promise<boolean> | boolean
  size?: 'sm' | 'md'
}

/** Not the holder: "Request access" with a note, or the pending request with "Cancel request". */
export function RequestControls({ mine, holderName, busy, onRequest, onCancel, size = 'md' }: RequestControlsProps) {
  const t = useTranslations('admin.kit')
  if (mine?.status === 'pending')
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="text-xs text-foreground-muted" title={mine.message ?? undefined}>
          {t('draftRequest.requested', { ago: timeAgo(mine.createdAt), expiry: expiresIn(mine.expiresAt, t) })}
        </span>
        <button type="button" className={ghostCls(size)} disabled={busy} onClick={() => void onCancel()}>
          {t('draftRequest.cancelRequest')}
        </button>
      </span>
    )
  return (
    <NoteDropdown
      label={t('draftLock.requestAccess')}
      title={t('draftRequest.askTitle', { name: holderName ?? t('draftRequest.theHolder') })}
      placeholder={t('draftRequest.whyPlaceholder')}
      submitLabel={t('draftRequest.sendRequest')}
      size={size}
      disabled={busy}
      onSubmit={onRequest}
    />
  )
}
