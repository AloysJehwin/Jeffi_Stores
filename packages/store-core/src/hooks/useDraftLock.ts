'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { subscribeLockEvents } from '@/lib/client/admin-events-client'
import { NO_REQUESTS, setLockEpoch, timeAgo, type DraftLockState, type DraftLockView, type DraftRequestsView } from '@/lib/client/draft-lock-client'
import { flushOpenDrafts, registerDraftFlush } from '@/lib/client/draft-flush'
import { useActionToast } from '@/components/admin/kit/toast'

export interface DraftViewer {
  adminId: string
  name: string | null
  mode: 'view' | 'edit'
  seenAt: string
}

export interface UseDraftLockOptions {
  resourceType: string
  resourceId: string | null | undefined
  /** Server-rendered state (getDraftLockState), so the first paint is already read-only when it should be. */
  initial?: DraftLockState | null
  /** Presence mode reported for this tab. */
  mode?: 'view' | 'edit'
  /** false = no heartbeat (list rows act on a draft without being shown as viewing it). */
  presence?: boolean
  /** Called when the lock moves away from this admin (takeover, handover, publish elsewhere). */
  onLost?: (lock: DraftLockView | null) => void
  /** Save the editor's unsaved changes now; runs before this draft (or any other) is handed over on request. */
  flush?: () => Promise<void> | void
  /** Server-rendered pending requests, like `initial`. */
  initialRequests?: DraftRequestsView | null
}

export interface UseDraftLockResult {
  lock: DraftLockView | null
  loaded: boolean
  isMine: boolean
  /** Free to take: no holder, released, or the holder can no longer edit. */
  claimable: boolean
  readOnly: boolean
  closed: boolean
  viewers: DraftViewer[]
  epoch: number | null
  canTakeOver: boolean
  canDiscard: boolean
  busy: boolean
  /** Changes autosave could not write after the lock was lost (offered as "Copy them"). */
  unsaved: string | null
  setUnsaved: (v: string | null) => void
  refresh: () => Promise<void>
  /** An autosave/save got 423: drop to read-only now and re-read the lock. */
  markLocked: (unsaved?: unknown) => void
  claim: () => Promise<boolean>
  release: () => Promise<boolean>
  handover: (toAdminId: string) => Promise<boolean>
  takeover: (reason: string) => Promise<boolean>
  /** Pending requests on this draft: asked of the viewer (holder) and the viewer's own. */
  requests: DraftRequestsView
  requestAccess: (message?: string) => Promise<boolean>
  /** Holder: save open editors, then hand the draft to the requester. */
  approve: (requestId: string, response?: string) => Promise<boolean>
  decline: (requestId: string, response?: string) => Promise<boolean>
  /** Requester: withdraw the pending request. */
  cancelRequest: () => Promise<boolean>
  /** Delete the draft through its type's own discard (DELETE on the lock API). */
  discard: () => Promise<boolean>
  candidates: () => Promise<{ adminId: string; name: string }[]>
}

const HEARTBEAT_MS = 20_000

function newTabId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  }
}

/** Per-admin draft lock for an editor: live holder, presence, and the lock actions. */
export function useDraftLock({ resourceType, resourceId, initial, mode = 'edit', presence = true, onLost, flush, initialRequests }: UseDraftLockOptions): UseDraftLockResult {
  const toast = useActionToast()
  const t = useTranslations('admin.kit')
  const [state, setState] = useState<DraftLockState | null>(initial ?? null)
  const [requests, setRequests] = useState<DraftRequestsView>(initialRequests ?? NO_REQUESTS)
  const [viewers, setViewers] = useState<DraftViewer[]>([])
  const [busy, setBusy] = useState(false)
  const [unsaved, setUnsaved] = useState<string | null>(null)
  const tabId = useRef<string>('')
  if (!tabId.current) tabId.current = newTabId()
  const wasMine = useRef<boolean>(!!initial?.isMine)
  // This tab's own release/handover already has its success toast.
  const ownAction = useRef(false)
  const [me, setMe] = useState<string | null>(null)
  const meRef = useRef<string | null>(null)
  const onLostRef = useRef(onLost)
  onLostRef.current = onLost
  const flushRef = useRef(flush)
  flushRef.current = flush
  const base = resourceId ? `/api/admin/draft-locks/${resourceType}/${resourceId}` : null

  const apply = useCallback(
    (next: DraftLockState & { viewers?: DraftViewer[]; me?: string; requests?: DraftRequestsView }) => {
      if (next.me) {
        setMe(next.me)
        meRef.current = next.me
      }
      if (next.requests) setRequests(next.requests)
      setState({
        lock: next.lock,
        draftExists: next.draftExists,
        isMine: next.isMine,
        canEdit: next.canEdit,
        canTakeOver: next.canTakeOver,
        canDiscard: next.canDiscard,
      })
      if (next.viewers) setViewers(next.viewers)
      const l = next.lock
      if (wasMine.current && !next.isMine) {
        if (ownAction.current) {
          /* released or handed over from this tab */
        } else if (l?.closedAt) {
          // Closed by this admin (the editor's own Publish has its own message): no second one naming them.
          if (!l.closedById || l.closedById !== meRef.current)
            toast.info(t('draftLock.closedToast', { name: l.closedByName ?? t('draftLock.someone'), reason: closedReasonText(t, l.closedReason) }))
        } else if (l?.via === 'takeover') {
          const name = l.ownerName ?? t('draftLock.anOwner')
          toast.warning(l.reason ? t('draftLock.tookOverReasonToast', { name, reason: l.reason }) : t('draftLock.tookOverToast', { name }))
        } else if (l?.via === 'handover' && l.ownerName) toast.info(t('draftLock.nowHolds', { name: l.ownerName }))
        else toast.warning(t('draftLock.lostHold'))
        onLostRef.current?.(l)
      }
      wasMine.current = next.isMine
      if (resourceId) setLockEpoch(resourceType, resourceId, next.isMine && l ? l.epoch : null)
    },
    [resourceId, resourceType, toast, t]
  )

  const refresh = useCallback(async () => {
    if (!base) return
    try {
      const r = await fetch(base, { cache: 'no-store' })
      if (r.ok) apply(await r.json())
    } catch {
      /* next heartbeat */
    }
  }, [base, apply])

  const beat = useCallback(
    async (leaving = false) => {
      if (!resourceId) return
      const body = JSON.stringify({ resourceType, resourceId, tabId: tabId.current, mode, leaving })
      if (leaving && typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon('/api/admin/draft-locks/presence', body)
        return
      }
      try {
        const r = await fetch('/api/admin/draft-locks/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
        if (r.ok && !leaving) apply(await r.json())
      } catch {
        /* offline */
      }
    },
    [resourceId, resourceType, mode, apply]
  )

  // Heartbeat doubles as the poll fallback when the event stream is down.
  useEffect(() => {
    if (!resourceId || !presence) return
    void beat()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void beat()
    }, HEARTBEAT_MS)
    const onVis = () => {
      if (document.visibilityState === 'visible') void beat()
    }
    const onHide = () => void beat(true)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', onHide)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', onHide)
      void beat(true)
      setLockEpoch(resourceType, resourceId, null)
    }
  }, [resourceId, resourceType, presence, beat])

  useEffect(() => {
    if (!resourceId) return
    return subscribeLockEvents(resourceType, resourceId, frame => {
      if (frame.type === 'presence') {
        if (frame.viewers) setViewers(frame.viewers as DraftViewer[])
        return
      }
      if (frame.type === 'request' && wasMine.current) {
        const name = frame.byName ?? t('draftRequest.anAdmin')
        toast.info(frame.reason ? t('draftLock.askedToastWithNote', { name, note: frame.reason }) : t('draftLock.askedToast', { name }))
      }
      void refresh()
    })
  }, [resourceId, resourceType, refresh, toast, t])

  // `null` payload = DELETE (discard the draft). `save`: flush open editors first (handover on request).
  const act = useCallback(
    async (payload: Record<string, unknown> | null, ok?: string, save = false): Promise<boolean> => {
      if (!base) return false
      setBusy(true)
      try {
        if (save) await flushOpenDrafts()
        const r = await fetch(
          base,
          payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : { method: 'DELETE' }
        )
        const data = await r.json().catch(() => ({}))
        if (!r.ok) {
          toast.error(data.error || t('draftLock.lockFailed'))
          void refresh()
          return false
        }
        ownAction.current = true
        try {
          apply(data)
        } finally {
          ownAction.current = false
        }
        if (ok) toast.success(ok)
        return true
      } catch {
        toast.error(t('draftLock.networkError'))
        return false
      } finally {
        setBusy(false)
      }
    },
    [base, apply, refresh, toast, t]
  )

  const lock = state?.lock ?? null
  const closed = !!lock?.closedAt
  const isMine = !!state?.isMine
  const hasFlush = !!flush

  // While this tab holds the draft, a handover on request saves the editor first.
  useEffect(() => {
    if (!isMine || !hasFlush) return
    return registerDraftFlush(() => flushRef.current?.())
  }, [isMine, hasFlush])
  const claimable = !!state && !isMine && state.canEdit
  // Unloaded = optimistic (the server still enforces); loaded = read-only unless it is ours or free.
  const readOnly = !!resourceId && !!state && !isMine && !claimable

  const markLocked = useCallback(
    (lost?: unknown) => {
      if (lost !== undefined) {
        try {
          setUnsaved(typeof lost === 'string' ? lost : JSON.stringify(lost, null, 2))
        } catch {
          /* not serialisable */
        }
      }
      setState(s => (s ? { ...s, isMine: false, canEdit: false } : { lock: null, draftExists: true, isMine: false, canEdit: false, canTakeOver: false, canDiscard: false }))
      wasMine.current = false
      if (resourceId) setLockEpoch(resourceType, resourceId, null)
      void refresh()
    },
    [refresh, resourceId, resourceType]
  )

  return useMemo(
    () => ({
      lock,
      loaded: !!state,
      isMine,
      claimable,
      readOnly,
      closed,
      viewers: viewers.filter(v => v.adminId !== me),
      epoch: isMine && lock ? lock.epoch : null,
      canTakeOver: !!state?.canTakeOver,
      canDiscard: !!state?.canDiscard,
      busy,
      unsaved,
      setUnsaved,
      refresh,
      markLocked,
      claim: () => act({ action: 'claim' }),
      release: () => act({ action: 'release' }, t('draftLock.released')),
      handover: (toAdminId: string) => act({ action: 'handover', toAdminId }, t('draftLock.handedOver')),
      takeover: (reason: string) => act({ action: 'takeover', reason }, t('draftLock.nowHold')),
      requests,
      requestAccess: (message?: string) => act({ action: 'request_access', message: message?.trim() || undefined }, t('draftLock.requestSent', { name: lock?.ownerName ?? t('draftRequest.theHolder') })),
      approve: (requestId: string, response?: string) => {
        const who = requests.incoming.find(r => r.id === requestId)?.requesterName
        return act({ action: 'approve', requestId, response: response?.trim() || undefined }, who ? t('draftLock.handedTo', { name: who }) : t('draftLock.handedOver'), true)
      },
      decline: (requestId: string, response?: string) => act({ action: 'decline', requestId, response: response?.trim() || undefined }, t('draftLock.declined')),
      cancelRequest: () => act({ action: 'cancel_request', requestId: requests.mine?.id }, t('draftLock.withdrawn')),
      discard: () => act(null, t('draftLock.deleted')),
      candidates: async () => {
        if (!base) return []
        const r = await fetch(`${base}?candidates=1`, { cache: 'no-store' })
        const data = await r.json().catch(() => ({}))
        return Array.isArray(data.candidates) ? data.candidates : []
      },
    }),
    [lock, state, isMine, claimable, readOnly, closed, viewers, me, busy, unsaved, refresh, markLocked, act, base, requests, t]
  )
}

type Tr = (key: string, values?: Record<string, string | number>) => string

/** The closed reason as a past-tense phrase ("published"); unknown codes read as "closed". */
function closedReasonText(t: Tr, reason: string | null | undefined): string {
  const known = ['published', 'discarded', 'finalized', 'sent', 'converted', 'deleted'].includes(reason ?? '') ? reason : 'other'
  return t(`draftLock.closedReason.${known}`) // i18n-keys: admin.kit.draftLock.closedReason.*
}

/** `t` is the admin.kit translator. */
export function lockSummary(lock: DraftLockView | null, t: Tr): string {
  if (!lock) return ''
  if (lock.closedAt) return t('draftLock.closedSummary', { name: lock.closedByName ?? t('draftLock.someone'), reason: closedReasonText(t, lock.closedReason), ago: timeAgo(lock.closedAt) })
  if (!lock.ownerId) return t('draftLock.unclaimed')
  return t('draftLock.draftBy', { name: lock.ownerName ?? t('draftLock.anotherAdmin'), ago: timeAgo(lock.startedAt) })
}
