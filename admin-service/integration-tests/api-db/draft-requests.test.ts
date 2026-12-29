// @vitest-environment node
//
// DB-backed API test (jeffi_test tier) — draft requests on the draft-locks route: request_access,
// approve, decline, cancel_request, and release closing pending requests. Drafts are held bills
// (cash_sale: one insert, invoices:write). Two fresh admins A and B; the seeded fixture stores scopes ['*'],
// which the lock's holder check (the owner's stored write scope) does not read as invoices:write.
import crypto from 'crypto'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('draft requests API (real DB)', () => {
  let LOCK_GET: (req: any, ctx: any) => Promise<Response>
  let LOCK_POST: (req: any, ctx: any) => Promise<Response>
  let REQUESTS_GET: (req: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let sidA = ''
  let sidB = ''
  const A = crypto.randomUUID()
  const userA = crypto.randomUUID()
  const B = crypto.randomUUID()
  const userB = crypto.randomUUID()
  const draftIds: string[] = []
  const requestIds = new Set<string>()
  const sfx = uniqueSuffix()

  const ctxFor = (id: string) => ({ params: Promise.resolve({ resourceType: 'cash_sale', resourceId: id }) })
  const url = (id: string) => `http://localhost/api/admin/draft-locks/cash_sale/${id}`

  async function post(sid: string, id: string, body: unknown) {
    const res = await LOCK_POST(await apiRequest('POST', url(id), { sid, body }) as any, ctxFor(id))
    const json = await res.json()
    if (json?.request?.id) requestIds.add(json.request.id)
    return { status: res.status, json }
  }
  async function getLock(sid: string, id: string) {
    const res = await LOCK_GET(await apiRequest('GET', url(id), { sid }) as any, ctxFor(id))
    return { status: res.status, json: await res.json() }
  }
  async function listRequests(sid: string, qs: string) {
    const res = await REQUESTS_GET(await apiRequest('GET', `http://localhost/api/admin/draft-locks/requests?${qs}`, { sid }) as any)
    return { status: res.status, json: await res.json() }
  }
  // A new draft's lock is backfilled to its creator.
  async function newDraft(label: string, owner = A) {
    const id = crypto.randomUUID()
    await db.query(`INSERT INTO cash_sale_drafts (id, admin_id, label) VALUES ($1, $2, $3)`, [id, owner, label])
    draftIds.push(id)
    return id
  }
  async function lockRow(id: string) {
    const { rows } = await db.query(`SELECT owner_admin_id, epoch, closed_at FROM draft_locks WHERE resource_type='cash_sale' AND resource_id=$1`, [id])
    return rows[0]
  }
  async function reqRow(id: string) {
    const { rows } = await db.query(`SELECT * FROM draft_access_requests WHERE id = $1`, [id])
    return rows[0]
  }
  async function notes(recipient: string, type: string) {
    const { rows } = await db.query(`SELECT * FROM admin_notifications WHERE recipient_admin_id = $1 AND type = $2`, [recipient, type])
    return rows
  }
  async function audits(action: string, id: string) {
    const { rows } = await db.query(`SELECT * FROM admin_audit_log WHERE action = $1 AND entity_type='cash_sale' AND entity_id = $2`, [action, id])
    return rows
  }

  let d1 = ''
  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    const lockRoute = await import('@admin/app/api/(admin)/admin/draft-locks/[resourceType]/[resourceId]/route')
    const reqRoute = await import('@admin/app/api/(admin)/admin/draft-locks/requests/route')
    LOCK_GET = lockRoute.GET as any
    LOCK_POST = lockRoute.POST as any
    REQUESTS_GET = reqRoute.GET as any

    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1, $2, 'Draft', 'Holder', 'customer'), ($3, $4, 'Draft', 'Requester', 'customer')`,
      [userA, `draftreq-a-${sfx}@jeffi.test`, userB, `draftreq-b-${sfx}@jeffi.test`]
    )
    await db.query(
      `INSERT INTO admins (id, user_id, role, scopes, is_active) VALUES ($1, $2, 'manager', '["invoices:write"]'::jsonb, true), ($3, $4, 'manager', '["invoices:write"]'::jsonb, true)`,
      [A, userA, B, userB]
    )
    ;({ sid: sidA } = await makeAdminSession(auth, A, ['invoices:write'], 'manager'))
    ;({ sid: sidB } = await makeAdminSession(auth, B, ['invoices:write'], 'manager'))
    d1 = await newDraft('Req test bill ' + sfx)
  })

  afterAll(async () => {
    const ids = [...draftIds]
    const reqs = [...requestIds]
    if (ids.length) {
      const { rows } = await db.query(`SELECT id FROM draft_access_requests WHERE resource_id = ANY($1::uuid[])`, [ids]).catch(() => ({ rows: [] as any[] }))
      rows.forEach((r: any) => reqs.push(r.id))
      await db.query(`DELETE FROM admin_notifications WHERE entity_id = ANY($1::text[]) OR entity_id = ANY($2::text[])`, [ids, reqs]).catch(() => {})
      await db.query(`DELETE FROM admin_audit_log WHERE entity_type='cash_sale' AND entity_id = ANY($1::text[])`, [ids]).catch(() => {})
      await db.query(`DELETE FROM draft_access_requests WHERE resource_id = ANY($1::uuid[])`, [ids]).catch(() => {})
      await db.query(`DELETE FROM draft_presence WHERE resource_id = ANY($1::uuid[])`, [ids]).catch(() => {})
      await db.query(`DELETE FROM editor_sessions WHERE resource_id = ANY($1::uuid[])`, [ids]).catch(() => {})
      await db.query(`DELETE FROM draft_locks WHERE resource_type='cash_sale' AND resource_id = ANY($1::uuid[])`, [ids]).catch(() => {})
      await db.query(`DELETE FROM cash_sale_drafts WHERE id = ANY($1::uuid[])`, [ids]).catch(() => {})
    }
    await db.query(`DELETE FROM admin_notifications WHERE recipient_admin_id = ANY($1::uuid[])`, [[A, B]]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = ANY($1::uuid[]) AND principal_type='admin'`, [[A, B]]).catch(() => {})
    await db.query(`DELETE FROM admins WHERE id = ANY($1::uuid[])`, [[A, B]]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[userA, userB]]).catch(() => {})
    await endPool()
  })

  let req1 = ''
  it('A claims; B asks with a note: pending row, bell row for A, audit, inbox and mine', async () => {
    const claim = await post(sidA, d1, { action: 'claim' })
    expect(claim.status).toBe(200)
    expect(claim.json.isMine).toBe(true)

    const ask = await post(sidB, d1, { action: 'request_access', message: 'Need this for the 5pm sale' })
    expect(ask.status).toBe(200)
    expect(ask.json.request.status).toBe('pending')
    expect(ask.json.requests.mine.id).toBe(ask.json.request.id)
    req1 = ask.json.request.id

    const row = await reqRow(req1)
    expect(row.status).toBe('pending')
    expect(row.requester_admin_id).toBe(B)
    expect(row.holder_admin_id).toBe(A)
    expect(row.message).toBe('Need this for the 5pm sale')

    const bell = await notes(A, 'draft_ask:' + req1)
    expect(bell.length).toBe(1)
    expect(bell[0].is_read).toBe(false)
    expect((await audits('request_access', d1)).length).toBe(1)

    const inbox = await listRequests(sidA, 'box=received&state=pending')
    expect(inbox.status).toBe(200)
    const item = inbox.json.items.find((i: any) => i.id === req1)
    expect(item).toBeTruthy()
    expect(item.label).toBeTruthy()
    expect(item.editHref).toBe(`/admin/cash-sale?draft=${d1}`)

    const bView = await getLock(sidB, d1)
    expect(bView.json.requests.mine.id).toBe(req1)
    const aView = await getLock(sidA, d1)
    expect(aView.json.requests.incoming.map((r: any) => r.id)).toContain(req1)
  })

  it('asking twice is 409 ALREADY_PENDING; asking for your own draft is 400 SELF', async () => {
    const again = await post(sidB, d1, { action: 'request_access' })
    expect(again.status).toBe(409)
    expect(again.json.code).toBe('ALREADY_PENDING')
    const self = await post(sidA, d1, { action: 'request_access' })
    expect(self.status).toBe(400)
    expect(self.json.code).toBe('SELF')
  })

  it('A approves: lock handed to B (epoch bumped), request approved, notifications and audit', async () => {
    const before = await lockRow(d1)
    expect(before.owner_admin_id).toBe(A)
    const res = await post(sidA, d1, { action: 'approve', requestId: req1, response: 'All yours' })
    expect(res.status).toBe(200)
    expect(res.json.request.status).toBe('approved')

    const after = await lockRow(d1)
    expect(after.owner_admin_id).toBe(B)
    expect(after.epoch).toBeGreaterThan(before.epoch)
    const row = await reqRow(req1)
    expect(row.status).toBe('approved')
    expect(row.response).toBe('All yours')
    expect(row.decided_by_admin_id).toBe(A)

    const ask = await notes(A, 'draft_ask:' + req1)
    expect(ask[0].is_read).toBe(true)
    expect((await notes(B, 'draft_request_approved')).some(n => n.entity_id === req1)).toBe(true)
    expect((await audits('request_approve', d1)).length).toBe(1)
  })

  it('decline: B now holds, A asks, B declines with a reply', async () => {
    const ask = await post(sidA, d1, { action: 'request_access', message: 'Can I have it back?' })
    expect(ask.status).toBe(200)
    const id = ask.json.request.id
    const res = await post(sidB, d1, { action: 'decline', requestId: id, response: 'Still busy' })
    expect(res.status).toBe(200)
    expect(res.json.request.status).toBe('declined')

    const row = await reqRow(id)
    expect(row.status).toBe('declined')
    expect(row.response).toBe('Still busy')
    expect((await lockRow(d1)).owner_admin_id).toBe(B)
    expect((await notes(A, 'draft_request_declined')).some(n => n.entity_id === id)).toBe(true)
    expect((await audits('request_decline', d1)).length).toBe(1)
  })

  it('cancel: A asks and withdraws; B can no longer approve (409 NOT_PENDING)', async () => {
    const ask = await post(sidA, d1, { action: 'request_access' })
    const id = ask.json.request.id
    const cancel = await post(sidA, d1, { action: 'cancel_request', requestId: id })
    expect(cancel.status).toBe(200)
    expect(cancel.json.request.status).toBe('cancelled')
    expect((await reqRow(id)).status).toBe('cancelled')
    expect((await audits('request_cancel', d1)).length).toBe(1)

    const late = await post(sidB, d1, { action: 'approve', requestId: id })
    expect(late.status).toBe(409)
    expect(late.json.code).toBe('NOT_PENDING')
    expect((await lockRow(d1)).owner_admin_id).toBe(B)
  })

  it('release by the holder leaves a pending request superseded', async () => {
    const ask = await post(sidA, d1, { action: 'request_access', message: 'Last try' })
    const id = ask.json.request.id
    const rel = await post(sidB, d1, { action: 'release' })
    expect(rel.status).toBe(200)

    expect((await reqRow(id)).status).toBe('superseded')
    const sent = await listRequests(sidA, 'box=sent&state=all')
    expect(sent.json.items.find((i: any) => i.id === id)?.status).toBe('superseded')
    const pending = await listRequests(sidA, 'box=sent&state=pending')
    expect(pending.json.items.some((i: any) => i.id === id)).toBe(false)
    // The requester is told it is closed.
    expect((await notes(A, 'draft_request_closed')).some(n => n.entity_id === id)).toBe(true)
  })

  it('one admin holds several drafts at once', async () => {
    const ids = [await newDraft('Multi 1 ' + sfx, B), await newDraft('Multi 2 ' + sfx, B), await newDraft('Multi 3 ' + sfx, B)]
    for (const id of ids) {
      const r = await post(sidB, id, { action: 'claim' })
      expect(r.status).toBe(200)
      expect(r.json.isMine).toBe(true)
    }
    const { rows } = await db.query(
      `SELECT resource_id FROM draft_locks WHERE resource_type='cash_sale' AND owner_admin_id = $1 AND closed_at IS NULL AND resource_id = ANY($2::uuid[])`,
      [B, ids]
    )
    expect(rows.length).toBe(3)
  })
})
