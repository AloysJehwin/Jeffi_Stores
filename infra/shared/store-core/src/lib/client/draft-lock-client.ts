// Browser-side draft-lock plumbing shared by editors: the epoch fence header and 423 errors.

import { flushOpenDrafts } from './draft-flush'

export const DRAFT_LOCK_EPOCH_HEADER = 'x-draft-lock-epoch'

export interface DraftLockView {
  resourceType: string
  resourceId: string
  ownerId: string | null
  ownerName: string | null
  ownerActive: boolean
  ownerCanEdit: boolean
  previousOwnerId: string | null
  previousOwnerName: string | null
  via: 'start' | 'claim' | 'handover' | 'takeover' | 'backfill'
  reason: string | null
  epoch: number
  startedAt: string
  acquiredAt: string
  lastActiveAt: string
  updatedAt: string
  closedAt: string | null
  closedReason: string | null
  closedById: string | null
  closedByName: string | null
}

/** A list row's lock badge: who holds the draft and whether it is the viewer. */
export interface DraftLockChip {
  ownerId: string
  ownerName: string | null
  lastActiveAt: string
  mine: boolean
}

export interface DraftLockState {
  lock: DraftLockView | null
  draftExists: boolean
  isMine: boolean
  canEdit: boolean
  canTakeOver: boolean
  canDiscard: boolean
}

export type DraftRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired' | 'superseded'

/** An admin asking the holder for a draft (the lock API's `requests`, the My drafts lists). */
export interface DraftRequestView {
  id: string
  resourceType: string
  resourceId: string
  requesterId: string
  requesterName: string | null
  holderId: string
  holderName: string | null
  message: string | null
  status: DraftRequestStatus
  response: string | null
  decidedById?: string | null
  decidedByName?: string | null
  createdAt: string
  expiresAt: string
  decidedAt: string | null
  label?: string
  typeLabel?: string
  editHref?: string
}

/** Pending requests the viewer sees on one draft: asked of them (holder) and their own. */
export interface DraftRequestsView {
  incoming: DraftRequestView[]
  mine: DraftRequestView | null
}

export const NO_REQUESTS: DraftRequestsView = { incoming: [], mine: null }

export type DraftRequestAction = 'approve' | 'decline' | 'cancel_request'

/** Answer or withdraw a request away from its editor (bell, My drafts). Approve saves open editors first. `error` is the server's text; none on a network failure, so the caller shows its own. */
export async function actOnDraftRequest(
  req: Pick<DraftRequestView, 'id' | 'resourceType' | 'resourceId'>,
  action: DraftRequestAction,
  response?: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (action === 'approve') await flushOpenDrafts()
    const r = await fetch(`/api/admin/draft-locks/${req.resourceType}/${req.resourceId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, requestId: req.id, response: response?.trim() || undefined }),
    })
    if (r.ok) return { ok: true }
    const data = await r.json().catch(() => ({}))
    return { ok: false, error: data.error || undefined }
  } catch {
    return { ok: false }
  }
}

/** "expires in 5h" for a pending request. `t` is the admin.kit translator. */
export function expiresIn(iso: string | null | undefined, t: (key: string, values?: Record<string, number>) => string): string {
  if (!iso) return ''
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  if (s <= 0) return t('draftRequest.expiry.expired')
  if (s < 3600) return t('draftRequest.expiry.minutes', { count: Math.max(1, Math.floor(s / 60)) })
  return t('draftRequest.expiry.hours', { count: Math.floor(s / 3600) })
}

const epochs = new Map<string, number>()

export function setLockEpoch(type: string, id: string, epoch: number | null) {
  const k = `${type}:${id}`
  if (epoch == null) epochs.delete(k)
  else epochs.set(k, epoch)
}

/** Send with every draft write so a tab that lost the lock is fenced (423 DRAFT_LOCK_STALE). */
export function lockHeaders(type: string, id: string | null | undefined): Record<string, string> {
  const e = id ? epochs.get(`${type}:${id}`) : undefined
  return e == null ? {} : { [DRAFT_LOCK_EPOCH_HEADER]: String(e) }
}

export class DraftLockedError extends Error {
  readonly status = 423
  constructor(
    message: string,
    readonly code: string,
    readonly lock: Partial<DraftLockView> | null
  ) {
    super(message)
    this.name = 'DraftLockedError'
  }
}

export function isDraftLockedError(e: unknown): e is DraftLockedError {
  return !!e && typeof e === 'object' && ((e as { status?: number }).status === 423 || (e as { name?: string }).name === 'DraftLockedError')
}

/** Throw on a non-2xx response: DraftLockedError for 423, a plain Error otherwise. */
export async function assertDraftResponse(res: Response, fallback = 'Save failed'): Promise<void> {
  if (res.ok) return
  const body = await res.json().catch(() => ({}))
  if (res.status === 423) throw new DraftLockedError(body.error || 'Someone else is editing this draft', body.code || 'DRAFT_LOCKED', body.lock ?? null)
  throw new Error(body.error || fallback)
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  // Locks are fetched in the browser, so the page's language is there to read.
  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang
  if (lang && !/^en\b/i.test(lang)) {
    const words = new Intl.RelativeTimeFormat(`${lang}-u-nu-latn`, { numeric: 'auto', style: 'short' })
    if (s < 60) return words.format(0, 'second')
    if (s < 3600) return words.format(-Math.floor(s / 60), 'minute')
    return s < 86400 ? words.format(-Math.floor(s / 3600), 'hour') : words.format(-Math.floor(s / 86400), 'day')
  }
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
