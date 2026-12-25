'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Lock, Users } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { lockSummary, type DraftViewer, type UseDraftLockResult } from '@/hooks/useDraftLock'
import { NO_REQUESTS, timeAgo, type DraftLockView } from '@/lib/client/draft-lock-client'
import { badgeCls } from './tones'
import { fitLabel } from './fit-label'
import { Dialog } from './dialog'
import { FormButton, TextArea } from './form'
import { IncomingRequests, RequestControls } from './draft-request'

// Draft-lock chrome: who holds a draft, who is looking, and the lock actions. The lock fetches
// live in useDraftLock; these components only render and call its actions.

const ghost =
  'control-md inline-flex items-center border border-border-secondary bg-surface text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const accent =
  'control-md inline-flex items-center border border-accent-500/40 bg-accent-500/10 text-accent-500 hover:bg-accent-500/20 font-semibold transition-colors disabled:opacity-50'

const initials = (n: string | null) =>
  (n ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase())
    .join('') || '?'

export function ViewerAvatars({ viewers }: { viewers: DraftViewer[] }) {
  const t = useTranslations('admin.kit')
  if (!viewers.length) return null
  const line = (v: DraftViewer) => {
    const name = v.name ?? t('draftLock.admin')
    return v.mode === 'edit' ? t('draftLock.viewerEditing', { name }) : t('draftLock.viewerViewing', { name })
  }
  return (
    <span className="inline-flex items-center gap-1" title={viewers.map(line).join(', ')}>
      <Users className="h-3.5 w-3.5 text-foreground-muted" aria-hidden />
      <span className="flex -space-x-1.5 rtl:space-x-reverse">
        {viewers.slice(0, 4).map(v => (
          <span
            key={v.adminId}
            className="flex h-5 w-5 items-center justify-center rounded-full border border-surface-elevated bg-surface-secondary text-[9px] font-semibold text-foreground-secondary"
          >
            {initials(v.name)}
          </span>
        ))}
      </span>
      {viewers.length > 4 && <span className="text-[11px] text-foreground-muted">+{viewers.length - 4}</span>}
    </span>
  )
}

/** "Priya editing" chip for list rows and view pages. */
export function DraftLockBadge({ lock, mine }: { lock: Pick<DraftLockView, 'ownerName' | 'ownerId' | 'lastActiveAt'> | null | undefined; mine?: boolean }) {
  const t = useTranslations('admin.kit')
  if (!lock?.ownerId) return null
  const { label, full } = fitLabel(mine ? t('draftLock.you') : (lock.ownerName ?? t('draftLock.anotherAdmin')))
  const active = t('draftLock.lastActive', { when: timeAgo(lock.lastActiveAt) })
  return (
    <span className={`${badgeCls(mine ? 'blue' : 'amber')} inline-flex items-center gap-1 ${full ? 'min-w-0 max-w-full' : ''}`} title={full ? `${full}, ${active}` : active}>
      <Lock className="h-3 w-3 shrink-0" aria-hidden />
      {label}
    </span>
  )
}

/** View-page action while another admin holds the draft: opens the editor read-only. */
export function ViewDraftLink({ held, compact }: { held: { ownerName: string; href: string }; compact?: boolean }) {
  const t = useTranslations('admin.kit')
  const { label, full } = fitLabel(t('draftLock.viewDraft', { name: held.ownerName }))
  return (
    <Link
      href={held.href}
      title={full}
      className={`${compact ? 'control-sm text-xs' : 'control-md'} inline-flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-400 ${full ? 'min-w-0 max-w-full' : ''}`}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {label}
    </Link>
  )
}

/** Disables every control inside when someone else holds the draft. */
export function LockedFieldset({ readOnly, children, className = '' }: { readOnly: boolean; children: ReactNode; className?: string }) {
  return (
    <fieldset disabled={readOnly} aria-readonly={readOnly} className={`m-0 min-w-0 border-0 p-0 ${className}`}>
      {children}
    </fieldset>
  )
}

export function HandoverDialog({ lock, open, onClose }: { lock: UseDraftLockResult; open: boolean; onClose: () => void }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [list, setList] = useState<{ adminId: string; name: string }[] | null>(null)
  const [pick, setPick] = useState('')
  const { candidates } = lock
  useEffect(() => {
    if (!open) return
    setList(null)
    setPick('')
    void candidates().then(setList)
  }, [open, candidates])
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('draftLock.handoverTitle')}
      description={t('draftLock.handoverDescription')}
      footer={
        <>
          <button type="button" className={ghost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <FormButton
            type="button"
            disabled={!pick || lock.busy}
            onClick={async () => {
              if (await lock.handover(pick)) onClose()
            }}
          >
            {t('draftLock.handOver')}
          </FormButton>
        </>
      }
    >
      {list == null ? (
        <p className="text-sm text-foreground-muted">{t('draftLock.loading')}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('draftLock.noCandidates')}</p>
      ) : (
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {list.map(c => (
            <label key={c.adminId} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm [overflow-wrap:anywhere] hover:bg-surface-secondary">
              <input className="shrink-0" type="radio" name="handover-to" value={c.adminId} checked={pick === c.adminId} onChange={() => setPick(c.adminId)} />
              {c.name}
            </label>
          ))}
        </div>
      )}
    </Dialog>
  )
}

export function TakeoverDialog({ lock, open, onClose }: { lock: UseDraftLockResult; open: boolean; onClose: () => void }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [reason, setReason] = useState('')
  useEffect(() => {
    if (open) setReason('')
  }, [open])
  const ok = reason.trim().length >= 3
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('draftLock.takeoverTitle')}
      description={t('draftLock.takeoverDescription', { name: lock.lock?.ownerName ?? t('draftLock.currentEditor') })}
      footer={
        <>
          <button type="button" className={ghost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <FormButton
            type="button"
            disabled={!ok || lock.busy}
            onClick={async () => {
              if (await lock.takeover(reason.trim())) onClose()
            }}
          >
            {t('draftLock.takeOver')}
          </FormButton>
        </>
      }
    >
      <label className="mb-1.5 block text-xs font-medium text-foreground-secondary" htmlFor="takeover-reason">
        {t('draftLock.reason')} <span className="text-red-500">*</span>
      </label>
      <TextArea id="takeover-reason" value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={500} autoFocus />
    </Dialog>
  )
}

/**
 * Lock state above an editor: holder, started / last active, live viewers, and the actions the
 * admin may take (Request access / Hand over / Release / Take over / Edit). The holder answers
 * pending requests here (Approve saves first, then hands over).
 */
export function DraftLockBanner({ lock, scope, className = '' }: { lock: UseDraftLockResult; scope: string; className?: string }) {
  const canWrite = useCanWrite(scope)
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [dialog, setDialog] = useState<'handover' | 'takeover' | null>(null)
  if (!lock.loaded && !lock.unsaved) return null
  const l = lock.lock
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lock.unsaved ?? '')
      lock.setUnsaved(null)
    } catch {
      /* clipboard blocked */
    }
  }

  let tone = 'border-border-default bg-surface-elevated'
  let text: ReactNode = null
  const actions: ReactNode[] = []
  // Older callers (and test doubles) may pass a lock without requests.
  const requests = lock.requests ?? NO_REQUESTS
  const incoming = lock.isMine && canWrite ? requests.incoming : []
  if (lock.isMine) {
    text = (
      <span className="text-foreground-secondary">
        {incoming.length ? t('draftLock.mineWithRequests', { count: incoming.length }) : t('draftLock.mine')}
      </span>
    )
    if (incoming.length) tone = 'border-accent-500/40 bg-accent-500/5'
    if (canWrite) {
      actions.push(
        <button key="handover" type="button" className={ghost} disabled={lock.busy} onClick={() => setDialog('handover')}>
          {t('draftLock.handOver')}
        </button>,
        <button key="release" type="button" className={ghost} disabled={lock.busy} onClick={() => void lock.release()}>
          {t('draftLock.release')}
        </button>
      )
    }
  } else if (lock.closed) {
    tone = 'border-blue-500/30 bg-blue-500/5'
    text = <span className="text-foreground-secondary">{lockSummary(l, t)}</span>
  } else if (l?.ownerId && !lock.claimable) {
    tone = 'border-amber-500/40 bg-amber-500/5'
    const parts = {
      summary: lockSummary(l, t),
      when: timeAgo(l.lastActiveAt),
      b: (c: ReactNode) => <span className="font-semibold text-foreground">{c}</span>,
    }
    text = (
      <span className="text-foreground-secondary">
        {l.via === 'takeover' && l.reason ? t.rich('draftLock.readOnlyTakenOver', { ...parts, reason: l.reason }) : t.rich('draftLock.readOnly', parts)}
      </span>
    )
    if (canWrite) {
      actions.push(
        <RequestControls
          key="request"
          mine={requests.mine}
          holderName={l.ownerName}
          busy={lock.busy}
          onRequest={message => lock.requestAccess(message)}
          onCancel={() => lock.cancelRequest()}
        />
      )
      if (lock.canTakeOver)
        actions.push(
          <button key="takeover" type="button" className={accent} disabled={lock.busy} onClick={() => setDialog('takeover')}>
            {t('draftLock.takeOver')}
          </button>
        )
    }
  } else if (lock.claimable) {
    text = <span className="text-foreground-secondary">{l?.ownerId ? t('draftLock.ownerLostAccess', { name: l.ownerName ?? t('draftLock.theEditor') }) : t('draftLock.noEditor')}</span>
    if (canWrite)
      actions.push(
        <button key="claim" type="button" className={accent} disabled={lock.busy} onClick={() => void lock.claim()}>
          {tc('actions.edit')}
        </button>
      )
  } else if (!lock.unsaved) {
    return null
  }

  return (
    <div className={`rounded-xl border px-4 py-2.5 text-sm ${tone} ${className}`} role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
          <Lock className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
          {text}
          <ViewerAvatars viewers={lock.viewers} />
          {lock.unsaved && (
            <span className="text-foreground-secondary">
              {t.rich('draftLock.unsaved', {
                btn: c => (
                  <button type="button" className="font-semibold text-accent-500 underline" onClick={() => void copy()}>
                    {c}
                  </button>
                ),
              })}
            </span>
          )}
        </div>
        {actions.length > 0 && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {incoming.length > 0 && (
        <div className="mt-2 border-t border-border-default pt-2">
          <IncomingRequests requests={incoming} busy={lock.busy} onApprove={id => lock.approve(id)} onDecline={(id, response) => lock.decline(id, response)} />
        </div>
      )}
      <HandoverDialog lock={lock} open={dialog === 'handover'} onClose={() => setDialog(null)} />
      <TakeoverDialog lock={lock} open={dialog === 'takeover'} onClose={() => setDialog(null)} />
    </div>
  )
}
