import * as dl from '@jeffi/draft-locks'
import type { DraftRequest, DraftResourceType } from '@jeffi/draft-locks'
import { query, withTransaction } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { createAdminNotification, type AdminNotificationSeverity } from '@/lib/shared/admin-notify'
import { canReceiveHandover, describeDraft, entityLabel, type DraftActor } from './draft-locks'
import { publishLockEvent } from './draft-lock-events'

// Draft requests around the SQL in @jeffi/draft-locks: the holder's bell row (with Approve /
// Decline), the requester's answer, the audit trail and the realtime frames.

export type { DraftRequest } from '@jeffi/draft-locks'
export { isDraftRequestError, REQUEST_TTL_HOURS } from '@jeffi/draft-locks'

/** Bell row type of a request to the holder: `draft_ask:<request id>` (the bell offers Approve / Decline). */
export const REQUEST_NOTIFICATION_PREFIX = 'draft_ask:'

const OPTS = { hasScope }
const pool: dl.SqlClient = { query: (text, params) => query(text, params as any[]) }

export type RequestActor = NonNullable<DraftActor> & { displayName?: string | null }

async function draftName(type: DraftResourceType, id: string) {
  const d = await describeDraft(type, id)
  return { name: `${entityLabel(type)} draft${d.label ? ` ${d.label}` : ''}`, href: d.href }
}

/** The request left pending: its row in the holder's bell is done. */
async function clearAsks(ids: string[]) {
  if (!ids.length) return
  try {
    await query(`UPDATE admin_notifications SET is_read = true, read_at = now() WHERE type = ANY($1::text[]) AND is_read = false`, [
      ids.map(id => REQUEST_NOTIFICATION_PREFIX + id),
    ])
  } catch {
    /* best effort */
  }
}

function tell(req: DraftRequest, kind: string, title: string, message: string | null, link: string, severity: AdminNotificationSeverity = 'info') {
  return createAdminNotification({
    type: `draft_request_${kind}`,
    category: 'drafts',
    title: title.slice(0, 255),
    message,
    link,
    entityType: 'draft_request',
    entityId: req.id,
    severity,
    recipientAdminId: req.requesterId,
  })
}

function frame(type: 'request' | 'request_update', req: DraftRequest, by: RequestActor, reason?: string | null) {
  return publishLockEvent({ type, resourceType: req.resourceType, resourceId: req.resourceId, lock: null, by: by.adminId, byName: by.displayName ?? null, reason: reason ?? null })
}

/** Ask the holder for the draft, with an optional note. Throws DraftRequestError (NO_HOLDER, SELF, ALREADY_PENDING). */
export async function requestDraft(actor: RequestActor, type: DraftResourceType, id: string, message?: string | null, request?: Request) {
  const req = await withTransaction(c => dl.createRequest(c, actor, type, id, message, OPTS))
  const d = await draftName(type, id)
  await createAdminNotification({
    type: REQUEST_NOTIFICATION_PREFIX + req.id,
    category: 'drafts',
    title: `${actor.displayName ?? 'An admin'} asked for your ${d.name}`.slice(0, 255),
    message: req.message || 'Approve to hand it over, or decline.',
    link: d.href,
    entityType: type,
    entityId: id,
    recipientAdminId: req.holderId,
  })
  await logAdminAudit({
    adminId: actor.adminId,
    action: 'request_access',
    entityType: type,
    entityId: id,
    summary: `Requested ${req.holderName ?? 'the holder'}'s ${entityLabel(type)} draft`,
    i18n: { key: 'draft.requested', params: { owner: req.holderName } },
    metadata: { requestId: req.id, holderId: req.holderId, message: req.message },
    request: request as any,
  })
  await frame('request', req, actor, req.message)
  return req
}

export async function getDraftRequest(id: string): Promise<DraftRequest | null> {
  return dl.getRequest(pool, id)
}

/** Holder approves (the draft is handed to the requester) or declines, with an optional reply. */
export async function decideDraftRequest(actor: RequestActor, requestId: string, decision: 'approve' | 'decline', response?: string | null, request?: Request) {
  if (decision === 'approve') {
    const cur = await dl.getRequest(pool, requestId)
    if (cur?.status === 'pending' && cur.holderId === actor.adminId && !(await canReceiveHandover(cur.resourceType, cur.requesterId)))
      throw new dl.DraftRequestError('CANNOT_EDIT', cur)
  }
  const res = await withTransaction(c => dl.decideRequest(c, actor, requestId, decision, response, OPTS))
  const req = res.request
  const d = await draftName(req.resourceType, req.resourceId)
  const by = actor.displayName ?? 'The holder'
  await clearAsks([req.id, ...res.superseded.map(s => s.id)])
  if (decision === 'approve') {
    await publishLockEvent({ type: 'handover', resourceType: req.resourceType, resourceId: req.resourceId, lock: res.lock?.lock ?? null, by: actor.adminId })
    await tell(req, 'approved', `${by} handed you the ${d.name}`, req.response, d.href)
    for (const s of res.superseded) {
      await tell(s, 'closed', `Your request for the ${d.name} is closed`, `${by} handed it to ${req.requesterName ?? 'another admin'}.`, d.href)
    }
  } else {
    await tell(req, 'declined', `${by} declined your request for the ${d.name}`, req.response, d.href, 'warning')
  }
  await logAdminAudit({
    adminId: actor.adminId,
    action: decision === 'approve' ? 'request_approve' : 'request_decline',
    entityType: req.resourceType,
    entityId: req.resourceId,
    summary:
      decision === 'approve'
        ? `Handed the ${entityLabel(req.resourceType)} draft to ${req.requesterName ?? 'another admin'} on request`
        : `Declined ${req.requesterName ?? 'an admin'}'s request for the ${entityLabel(req.resourceType)} draft`,
    i18n: { key: decision === 'approve' ? 'draft.requestApproved' : 'draft.requestDeclined', params: { owner: req.requesterName } },
    metadata: { requestId: req.id, requesterId: req.requesterId, response: req.response, epoch: res.lock?.lock?.epoch ?? null },
    request: request as any,
  })
  await frame('request_update', req, actor)
  return res
}

/** Requester withdraws their pending request. */
export async function cancelDraftRequest(actor: RequestActor, requestId: string, request?: Request) {
  const req = await withTransaction(c => dl.cancelRequest(c, actor, requestId))
  await clearAsks([req.id])
  await logAdminAudit({
    adminId: actor.adminId,
    action: 'request_cancel',
    entityType: req.resourceType,
    entityId: req.resourceId,
    summary: `Withdrew the request for ${req.holderName ?? 'the holder'}'s ${entityLabel(req.resourceType)} draft`,
    i18n: { key: 'draft.requestCancelled', params: { owner: req.holderName } },
    metadata: { requestId: req.id },
    request: request as any,
  })
  await frame('request_update', req, actor)
  return req
}

/**
 * After a release, handover or takeover: the pending requests on the draft are answered by it.
 * A handover to a requester approves theirs; everyone else is told. Never throws.
 */
export async function closeDraftRequests(
  actor: RequestActor,
  type: DraftResourceType,
  id: string,
  cause: 'released' | 'handover' | 'takeover',
  toAdmin?: { id: string; name: string | null } | null
) {
  try {
    const approvedFor = cause === 'handover' && toAdmin ? { requesterId: toAdmin.id, by: actor.adminId } : null
    const closed = await withTransaction(c => dl.closePending(c, type, id, 'superseded', approvedFor))
    if (!closed.length) return
    await clearAsks(closed.map(r => r.id))
    const d = await draftName(type, id)
    const by = actor.displayName ?? 'An admin'
    for (const r of closed) {
      if (r.requesterId === actor.adminId || r.status === 'approved') continue
      if (cause === 'released') await tell(r, 'closed', `${by} released the ${d.name}`, 'Nobody holds it now: open it to edit.', d.href)
      else if (cause === 'takeover') await tell(r, 'closed', `Your request for the ${d.name} is closed`, `${by} took it over.`, d.href)
      else await tell(r, 'closed', `Your request for the ${d.name} is closed`, `${by} handed it to ${toAdmin?.name ?? 'another admin'}.`, d.href)
    }
    await frame('request_update', closed[0], actor)
  } catch (err) {
    console.error('[draft-requests] close failed for', type, id, err)
  }
}

export interface DraftRequestsView {
  /** Pending requests to the viewer, as holder. */
  incoming: DraftRequest[]
  /** The viewer's own pending request on this draft. */
  mine: DraftRequest | null
}

/** For the lock API: what the viewer sees of the draft's pending requests. */
export async function draftRequestsFor(adminId: string, type: DraftResourceType, id: string): Promise<DraftRequestsView> {
  try {
    const all = await dl.requestsOn(pool, type, id)
    return { incoming: all.filter(r => r.holderId === adminId), mine: all.find(r => r.requesterId === adminId) ?? null }
  } catch {
    return { incoming: [], mine: null }
  }
}

/** List rows: the viewer's pending requests (sent or received) per draft, keyed `type:id`. */
export async function draftRequestsByKey(adminId: string, keys: { type: DraftResourceType; id: string }[]): Promise<Record<string, DraftRequestsView>> {
  const out: Record<string, DraftRequestsView> = {}
  try {
    for (const r of await dl.requestsForDrafts(pool, adminId, keys)) {
      const k = `${r.resourceType}:${r.resourceId}`
      const v = (out[k] ??= { incoming: [], mine: null })
      if (r.holderId === adminId) v.incoming.push(r)
      else if (r.requesterId === adminId) v.mine = r
    }
  } catch {
    /* table missing on a store not yet released: no chips */
  }
  return out
}

export async function listDraftRequests(adminId: string, box: 'received' | 'sent', types: DraftResourceType[], pendingOnly: boolean) {
  return dl.listRequests(pool, { adminId, box, types, pendingOnly, limit: pendingOnly ? 200 : 50 })
}

/** Sweep: persist expired / superseded requests and tell their requesters. */
export async function settleDraftRequests(): Promise<number> {
  const rows = await dl.settleRequests(pool)
  if (!rows.length) return 0
  await clearAsks(rows.map(r => r.id))
  for (const r of rows) {
    const d = await draftName(r.resourceType, r.resourceId)
    if (r.status === 'expired') {
      await tell(r, 'expired', `Your request for the ${d.name} expired`, `${r.holderName ?? 'The holder'} did not answer within ${dl.REQUEST_TTL_HOURS} hours.`, d.href)
      await logAdminAudit({
        adminId: null,
        action: 'request_expire',
        entityType: r.resourceType,
        entityId: r.resourceId,
        summary: `${r.requesterName ?? 'An admin'}'s request for the ${entityLabel(r.resourceType)} draft expired`,
        i18n: { key: 'draft.requestExpired', params: { owner: r.requesterName } },
        metadata: { requestId: r.id, requesterId: r.requesterId, holderId: r.holderId },
      })
    } else {
      await tell(r, 'closed', `Your request for the ${d.name} is closed`, 'The draft was published, discarded or changed hands.', d.href)
    }
  }
  return rows.length
}
