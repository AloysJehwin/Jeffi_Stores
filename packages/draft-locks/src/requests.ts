import { DRAFT_RESOURCES, type DraftResourceType } from './registry'
import { getLock, handover, isDraftLockError, q, type LockActor, type LockOpts, type LockResult, type SqlClient } from './locks'
import { draftLabels } from './presence'

// Asking the holder of a draft for it: pending until approved (the lock is handed to the
// requester), declined, cancelled, expired, or superseded (the draft changed hands some other way).

/** How long a request waits for the holder (the column default says the same). */
export const REQUEST_TTL_HOURS = 24

export type DraftRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired' | 'superseded'

export interface DraftRequest {
  id: string
  resourceType: DraftResourceType
  resourceId: string
  requesterId: string
  requesterName: string | null
  holderId: string
  holderName: string | null
  message: string | null
  /** Effective status: a pending row past its expiry or whose holder lost the lock reads as expired / superseded. */
  status: DraftRequestStatus
  response: string | null
  decidedById: string | null
  decidedByName: string | null
  createdAt: string
  expiresAt: string
  decidedAt: string | null
  label?: string
  typeLabel?: string
  editHref?: string
}

export type DraftRequestErrorCode = 'NO_HOLDER' | 'SELF' | 'ALREADY_PENDING' | 'NOT_FOUND' | 'FORBIDDEN' | 'NOT_PENDING' | 'CANNOT_EDIT'

const STATUS_FOR: Record<DraftRequestErrorCode, number> = { NO_HOLDER: 409, SELF: 400, ALREADY_PENDING: 409, NOT_FOUND: 404, FORBIDDEN: 403, NOT_PENDING: 409, CANNOT_EDIT: 409 }
const MESSAGE_FOR: Record<DraftRequestErrorCode, string> = {
  NO_HOLDER: 'Nobody holds this draft. Claim it instead.',
  SELF: 'You already hold this draft',
  ALREADY_PENDING: 'You already asked for this draft',
  NOT_FOUND: 'Request not found',
  FORBIDDEN: 'This request is not yours to answer',
  NOT_PENDING: 'This request is no longer pending',
  CANNOT_EDIT: 'That admin can no longer edit this draft',
}

export class DraftRequestError extends Error {
  readonly name = 'DraftRequestError'
  readonly status: number
  constructor(
    readonly code: DraftRequestErrorCode,
    readonly request: DraftRequest | null = null
  ) {
    super(MESSAGE_FOR[code])
    this.status = STATUS_FOR[code]
  }
}

export function isDraftRequestError(e: unknown): e is DraftRequestError {
  return !!e && typeof e === 'object' && (e as { name?: string }).name === 'DraftRequestError'
}

const NAME = (u: string) => `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', ${u}.first_name, ${u}.last_name)), ''), ${u}.email)`

// The holder still holds an open lock: otherwise a pending row is stale.
const LIVE = `l.closed_at IS NULL AND l.owner_admin_id = r.holder_admin_id`

const REQ_SELECT = `
  SELECT r.*, ${NAME('ru')} AS requester_name, ${NAME('hu')} AS holder_name, ${NAME('du')} AS decided_by_name,
         CASE WHEN r.status <> 'pending' THEN r.status WHEN r.expires_at <= now() THEN 'expired'
              WHEN ${LIVE} THEN 'pending' ELSE 'superseded' END AS state
    FROM draft_access_requests r
    LEFT JOIN draft_locks l ON l.resource_type = r.resource_type AND l.resource_id = r.resource_id
    LEFT JOIN admins ra ON ra.id = r.requester_admin_id LEFT JOIN users ru ON ru.id = ra.user_id
    LEFT JOIN admins ha ON ha.id = r.holder_admin_id LEFT JOIN users hu ON hu.id = ha.user_id
    LEFT JOIN admins da ON da.id = r.decided_by_admin_id LEFT JOIN users du ON du.id = da.user_id`

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : v == null ? '' : String(v))

export function toRequest(row: Record<string, any>): DraftRequest {
  return {
    id: row.id,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    requesterId: row.requester_admin_id,
    requesterName: row.requester_name ?? null,
    holderId: row.holder_admin_id,
    holderName: row.holder_name ?? null,
    message: row.message ?? null,
    status: (row.state ?? row.status) as DraftRequestStatus,
    response: row.response ?? null,
    decidedById: row.decided_by_admin_id ?? null,
    decidedByName: row.decided_by_name ?? null,
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    decidedAt: row.decided_at == null ? null : iso(row.decided_at),
  }
}

export async function getRequest(c: SqlClient, id: string, forUpdate = false): Promise<DraftRequest | null> {
  const r = await q(c, `${REQ_SELECT} WHERE r.id = $1${forUpdate ? ' FOR UPDATE OF r' : ''}`, [id])
  return r.rows[0]?.id ? toRequest(r.rows[0]) : null
}

/**
 * Ask the current holder for the draft. One pending request per requester and draft: asking
 * again while one is pending throws ALREADY_PENDING with it.
 */
export async function createRequest(
  c: SqlClient,
  actor: LockActor,
  type: DraftResourceType,
  id: string,
  message: string | null | undefined,
  opts: LockOpts = {}
): Promise<DraftRequest> {
  const lock = await getLock(c, type, id, opts)
  if (!lock || lock.closedAt || !lock.ownerId || !lock.ownerCanEdit) throw new DraftRequestError('NO_HOLDER')
  if (lock.ownerId === actor.adminId) throw new DraftRequestError('SELF')
  // A stale pending row of this requester would block the unique index.
  await q(c,
    `UPDATE draft_access_requests SET status = CASE WHEN expires_at <= now() THEN 'expired' ELSE 'superseded' END, decided_at = now()
      WHERE resource_type = $1 AND resource_id = $2 AND requester_admin_id = $3 AND status = 'pending'
        AND (expires_at <= now() OR holder_admin_id <> $4)`,
    [type, id, actor.adminId, lock.ownerId]
  )
  const note = message?.trim().slice(0, 500) || null
  const ins = await q(c,
    `INSERT INTO draft_access_requests (resource_type, resource_id, requester_admin_id, holder_admin_id, message)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (resource_type, resource_id, requester_admin_id) WHERE status = 'pending' DO NOTHING RETURNING id`,
    [type, id, actor.adminId, lock.ownerId, note]
  )
  if (!ins.rows[0]) {
    const open = await q(c, `${REQ_SELECT} WHERE r.resource_type = $1 AND r.resource_id = $2 AND r.requester_admin_id = $3 AND r.status = 'pending'`, [type, id, actor.adminId])
    throw new DraftRequestError('ALREADY_PENDING', open.rows[0] ? toRequest(open.rows[0]) : null)
  }
  return (await getRequest(c, ins.rows[0].id))!
}

export interface DecideResult {
  request: DraftRequest
  /** Approve: the handover. */
  lock: LockResult | null
  /** Other pending requests on the draft, closed because it changed hands. */
  superseded: DraftRequest[]
}

/**
 * The holder answers. Approve hands the lock to the requester (waits on the lock row, so an
 * in-flight save lands first) and supersedes the draft's other pending requests.
 */
export async function decideRequest(
  c: SqlClient,
  actor: LockActor,
  requestId: string,
  decision: 'approve' | 'decline',
  response?: string | null,
  opts: LockOpts = {}
): Promise<DecideResult> {
  const req = await getRequest(c, requestId, true)
  if (!req) throw new DraftRequestError('NOT_FOUND')
  if (req.holderId !== actor.adminId) throw new DraftRequestError('FORBIDDEN', req)
  // Stale rows (expired, holder lost the lock) read as such here; the sweep writes them.
  if (req.status !== 'pending') throw new DraftRequestError('NOT_PENDING', req)
  let lock: LockResult | null = null
  if (decision === 'approve') {
    try {
      lock = await handover(c, actor, req.resourceType, req.resourceId, req.requesterId, opts)
    } catch (err) {
      if (!isDraftLockError(err)) throw err
      throw new DraftRequestError('NOT_PENDING', { ...req, status: 'superseded' })
    }
  }
  await q(c,
    `UPDATE draft_access_requests SET status = $2, response = $3, decided_by_admin_id = $4, decided_at = now() WHERE id = $1`,
    [req.id, decision === 'approve' ? 'approved' : 'declined', response?.trim().slice(0, 500) || null, actor.adminId]
  )
  const superseded = decision === 'approve' ? await closePending(c, req.resourceType, req.resourceId, 'superseded') : []
  return { request: (await getRequest(c, req.id))!, lock, superseded }
}

/** The requester withdraws a pending request. */
export async function cancelRequest(c: SqlClient, actor: LockActor, requestId: string): Promise<DraftRequest> {
  const req = await getRequest(c, requestId, true)
  if (!req) throw new DraftRequestError('NOT_FOUND')
  if (req.requesterId !== actor.adminId) throw new DraftRequestError('FORBIDDEN', req)
  if (req.status !== 'pending') throw new DraftRequestError('NOT_PENDING', req)
  await q(c, `UPDATE draft_access_requests SET status = 'cancelled', decided_by_admin_id = $2, decided_at = now() WHERE id = $1`, [req.id, actor.adminId])
  return (await getRequest(c, req.id))!
}

/**
 * Close every pending request on a draft (it was released, handed over, taken over), returning
 * them. `approvedFor`: that requester got the draft, so their request reads as approved.
 */
export async function closePending(
  c: SqlClient,
  type: DraftResourceType,
  id: string,
  status: 'superseded' | 'cancelled' = 'superseded',
  approvedFor?: { requesterId: string; by: string } | null
): Promise<DraftRequest[]> {
  const ids: string[] = []
  if (approvedFor) {
    const a = await q(c,
      `UPDATE draft_access_requests SET status = 'approved', decided_by_admin_id = $4, decided_at = now()
        WHERE resource_type = $1 AND resource_id = $2 AND requester_admin_id = $3 AND status = 'pending' RETURNING id`,
      [type, id, approvedFor.requesterId, approvedFor.by]
    )
    ids.push(...a.rows.map(x => x.id))
  }
  const r = await q(c,
    `UPDATE draft_access_requests SET status = $3, decided_at = now()
      WHERE resource_type = $1 AND resource_id = $2 AND status = 'pending' RETURNING id`,
    [type, id, status]
  )
  ids.push(...r.rows.map(x => x.id))
  if (!ids.length) return []
  const rows = await q(c, `${REQ_SELECT} WHERE r.id = ANY($1::uuid[]) ORDER BY r.created_at`, [ids])
  return rows.rows.map(toRequest)
}

/** Live pending requests on one draft, oldest first. */
export async function requestsOn(c: SqlClient, type: DraftResourceType, id: string): Promise<DraftRequest[]> {
  const r = await q(c,
    `${REQ_SELECT} WHERE r.resource_type = $1 AND r.resource_id = $2 AND r.status = 'pending' AND r.expires_at > now() AND ${LIVE}
      ORDER BY r.created_at`,
    [type, id]
  )
  return r.rows.map(toRequest)
}

/** Live pending requests on these drafts where the admin is the requester or the holder (list rows). */
export async function requestsForDrafts(c: SqlClient, adminId: string, keys: { type: DraftResourceType; id: string }[]): Promise<DraftRequest[]> {
  if (!keys.length) return []
  const r = await q(c,
    `${REQ_SELECT} WHERE (r.resource_type, r.resource_id) IN (SELECT * FROM unnest($1::text[], $2::uuid[]))
        AND r.status = 'pending' AND r.expires_at > now() AND ${LIVE} AND (r.requester_admin_id = $3 OR r.holder_admin_id = $3)
      ORDER BY r.created_at`,
    [keys.map(k => k.type), keys.map(k => k.id), adminId]
  )
  return r.rows.map(toRequest)
}

/** The admin's inbox (`received`, as holder) or outbox (`sent`), newest first, with draft labels and links. */
export async function listRequests(
  c: SqlClient,
  opts: { adminId: string; box: 'received' | 'sent'; types: DraftResourceType[]; pendingOnly?: boolean; limit?: number }
): Promise<DraftRequest[]> {
  if (!opts.types.length) return []
  const who = opts.box === 'received' ? 'r.holder_admin_id' : 'r.requester_admin_id'
  const pending = opts.pendingOnly ? ` AND r.status = 'pending' AND r.expires_at > now() AND ${LIVE}` : ''
  const r = await q(c,
    `${REQ_SELECT} WHERE ${who} = $1 AND r.resource_type = ANY($2::text[])${pending} ORDER BY r.created_at DESC LIMIT $3`,
    [opts.adminId, opts.types, Math.max(1, Math.min(opts.limit ?? 50, 200))]
  )
  const out = r.rows.map(toRequest)
  const names = await draftLabels(c, out)
  return out.map(x => {
    const meta = names.get(`${x.resourceType}:${x.resourceId}`)
    const def = DRAFT_RESOURCES[x.resourceType]
    return { ...x, label: meta?.label ?? def?.label ?? x.resourceType, typeLabel: def?.label, editHref: def?.editHref(x.resourceId, meta?.ref) }
  })
}

/** Sweep: persist pending requests that expired or whose holder lost the lock (published, discarded, …). */
export async function settleRequests(c: SqlClient): Promise<DraftRequest[]> {
  const r = await q(c,
    `UPDATE draft_access_requests r SET status = CASE WHEN r.expires_at <= now() THEN 'expired' ELSE 'superseded' END, decided_at = now()
      WHERE r.status = 'pending' AND (r.expires_at <= now() OR NOT EXISTS (
              SELECT 1 FROM draft_locks l WHERE l.resource_type = r.resource_type AND l.resource_id = r.resource_id AND ${LIVE}))
      RETURNING r.id`
  )
  if (!r.rows.length) return []
  const rows = await q(c, `${REQ_SELECT} WHERE r.id = ANY($1::uuid[])`, [r.rows.map(x => x.id)])
  return rows.rows.map(toRequest)
}
