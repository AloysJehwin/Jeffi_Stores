import { describe, it, expect } from 'vitest'
import {
  DraftRequestError,
  isDraftRequestError,
  toRequest,
  getRequest,
  createRequest,
  decideRequest,
  cancelRequest,
  closePending,
  requestsOn,
  requestsForDrafts,
  listRequests,
  settleRequests,
} from '../src/requests'
import { FakeClient, lockRow } from './helpers'

const HOLDER = { adminId: 'admin-1', role: 'administrator', scopes: [] as string[] }
const ASKER = { adminId: 'admin-2', role: 'administrator', scopes: [] as string[] }

function reqRow(over: Record<string, any> = {}): Record<string, any> {
  return {
    id: 'req-1',
    resource_type: 'product',
    resource_id: 'res-1',
    requester_admin_id: 'admin-2',
    requester_name: 'Asker',
    holder_admin_id: 'admin-1',
    holder_name: 'Holder',
    message: null,
    status: 'pending',
    state: 'pending',
    response: null,
    decided_by_admin_id: null,
    decided_by_name: null,
    created_at: '2026-01-01T00:00:00.000Z',
    expires_at: '2026-01-02T00:00:00.000Z',
    decided_at: null,
    ...over,
  }
}

describe('DraftRequestError', () => {
  it('maps each code to its HTTP status', () => {
    const expected = { NO_HOLDER: 409, SELF: 400, ALREADY_PENDING: 409, NOT_FOUND: 404, FORBIDDEN: 403, NOT_PENDING: 409, CANNOT_EDIT: 409 }
    for (const [code, status] of Object.entries(expected)) {
      const e = new DraftRequestError(code as any)
      expect(e.status).toBe(status)
      expect(e.code).toBe(code)
      expect(e.message.length).toBeGreaterThan(0)
      expect(e.request).toBeNull()
    }
  })
  it('carries the request', () => {
    const r = toRequest(reqRow())
    expect(new DraftRequestError('NOT_PENDING', r).request).toBe(r)
  })
  it('isDraftRequestError duck-types by name', () => {
    expect(isDraftRequestError(new DraftRequestError('SELF'))).toBe(true)
    expect(isDraftRequestError({ name: 'DraftRequestError' })).toBe(true)
    expect(isDraftRequestError(new Error('x'))).toBe(false)
    expect(isDraftRequestError(null)).toBe(false)
    expect(isDraftRequestError('str')).toBe(false)
  })
})

describe('toRequest', () => {
  it('maps a row and uses the computed state as status', () => {
    const r = toRequest(reqRow({ status: 'pending', state: 'superseded', message: 'please' }))
    expect(r.status).toBe('superseded')
    expect(r.requesterId).toBe('admin-2')
    expect(r.holderName).toBe('Holder')
    expect(r.message).toBe('please')
    expect(r.decidedAt).toBeNull()
  })
  it('falls back to the status column when there is no state', () => {
    const { state, ...row } = reqRow({ status: 'declined' })
    expect(toRequest(row).status).toBe('declined')
  })
  it('converts dates to ISO and nulls missing values', () => {
    const d = new Date('2026-05-05T10:00:00.000Z')
    const r = toRequest(reqRow({ created_at: d, decided_at: d, expires_at: undefined, requester_name: undefined, response: undefined }))
    expect(r.createdAt).toBe('2026-05-05T10:00:00.000Z')
    expect(r.decidedAt).toBe('2026-05-05T10:00:00.000Z')
    expect(r.expiresAt).toBe('')
    expect(r.requesterName).toBeNull()
    expect(r.response).toBeNull()
  })
})

describe('getRequest', () => {
  it('returns null without a row, or an empty join row', async () => {
    expect(await getRequest(new FakeClient(), 'x')).toBeNull()
    const c = new FakeClient().on('SELECT r.*', { rows: [{ requester_name: null }] })
    expect(await getRequest(c, 'x')).toBeNull()
  })
  it('adds FOR UPDATE OF r only when asked', async () => {
    const c = new FakeClient().on('SELECT r.*', { rows: [reqRow()] })
    await getRequest(c, 'req-1')
    await getRequest(c, 'req-1', true)
    expect(c.calls[0].text).not.toContain('FOR UPDATE')
    expect(c.calls[1].text).toContain('FOR UPDATE OF r')
    expect(c.calls[0].params).toEqual(['req-1'])
  })
})

describe('createRequest', () => {
  const insertOk = () =>
    new FakeClient()
      .on('FROM draft_locks l', { rows: [lockRow()] })
      .on('UPDATE draft_access_requests', { rowCount: 0 })
      .on('INSERT INTO draft_access_requests', { rows: [{ id: 'req-1' }] })
      .on('SELECT r.*', { rows: [reqRow({ message: 'need it' })] })

  it('NO_HOLDER when there is no lock', async () => {
    await expect(createRequest(new FakeClient(), ASKER, 'product', 'res-1', null)).rejects.toMatchObject({ code: 'NO_HOLDER' })
  })
  it('NO_HOLDER when the lock has no owner', async () => {
    const c = new FakeClient().on('FROM draft_locks l', { rows: [lockRow({ owner_admin_id: null })] })
    await expect(createRequest(c, ASKER, 'product', 'res-1', null)).rejects.toMatchObject({ code: 'NO_HOLDER' })
  })
  it('NO_HOLDER when the lock is closed', async () => {
    const c = new FakeClient().on('FROM draft_locks l', { rows: [lockRow({ closed_at: 'x' })] })
    await expect(createRequest(c, ASKER, 'product', 'res-1', null)).rejects.toMatchObject({ code: 'NO_HOLDER' })
  })
  it('NO_HOLDER when the holder can no longer edit', async () => {
    const c = new FakeClient().on('FROM draft_locks l', { rows: [lockRow({ owner_active: false })] })
    await expect(createRequest(c, ASKER, 'product', 'res-1', null)).rejects.toMatchObject({ code: 'NO_HOLDER' })
  })
  it('SELF when the actor holds it', async () => {
    const c = new FakeClient().on('FROM draft_locks l', { rows: [lockRow()] })
    await expect(createRequest(c, HOLDER, 'product', 'res-1', null)).rejects.toMatchObject({ code: 'SELF' })
    expect(c.matching('INSERT INTO draft_access_requests').length).toBe(0)
  })
  it('ALREADY_PENDING when the insert conflicts, with the open request', async () => {
    const c = new FakeClient()
      .on('FROM draft_locks l', { rows: [lockRow()] })
      .on('UPDATE draft_access_requests', { rowCount: 0 })
      .on('INSERT INTO draft_access_requests', { rows: [] })
      .on('SELECT r.*', { rows: [reqRow()] })
    const err = await createRequest(c, ASKER, 'product', 'res-1', null).catch(e => e)
    expect(isDraftRequestError(err)).toBe(true)
    expect(err.code).toBe('ALREADY_PENDING')
    expect(err.request?.id).toBe('req-1')
  })
  it('ALREADY_PENDING with a null request when the open row vanished', async () => {
    const c = new FakeClient().on('FROM draft_locks l', { rows: [lockRow()] }).on('INSERT INTO draft_access_requests', { rows: [] })
    const err = await createRequest(c, ASKER, 'product', 'res-1', null).catch(e => e)
    expect(err.code).toBe('ALREADY_PENDING')
    expect(err.request).toBeNull()
  })
  it('inserts and returns the mapped request with the note', async () => {
    const c = insertOk()
    const r = await createRequest(c, ASKER, 'product', 'res-1', '  need it  ')
    expect(r.id).toBe('req-1')
    expect(r.message).toBe('need it')
    expect(r.status).toBe('pending')
    expect(c.first('INSERT INTO draft_access_requests')?.params).toEqual(['product', 'res-1', 'admin-2', 'admin-1', 'need it'])
  })
  it('stores a blank note as null and caps it at 500 chars', async () => {
    const c = insertOk()
    await createRequest(c, ASKER, 'product', 'res-1', '   ')
    expect(c.first('INSERT INTO draft_access_requests')?.params[4]).toBeNull()
    const c2 = insertOk()
    await createRequest(c2, ASKER, 'product', 'res-1', 'x'.repeat(600))
    expect((c2.first('INSERT INTO draft_access_requests')?.params[4] as string).length).toBe(500)
  })
  it('clears this requester stale pending row first', async () => {
    const c = insertOk()
    await createRequest(c, ASKER, 'product', 'res-1', undefined)
    const stale = c.first('UPDATE draft_access_requests')!
    expect(stale.params).toEqual(['product', 'res-1', 'admin-2', 'admin-1'])
    expect(c.calls.indexOf(stale)).toBeLessThan(c.calls.indexOf(c.first('INSERT INTO draft_access_requests')!))
  })
})

describe('decideRequest', () => {
  const approveClient = () =>
    new FakeClient()
      .on('r.id = $1', { rows: [reqRow()] }, 1)
      .on('r.id = $1', { rows: [reqRow({ status: 'approved', state: 'approved', decided_by_admin_id: 'admin-1' })] })
      .on('FOR UPDATE OF l', { rows: [lockRow({ owner_admin_id: 'admin-1', epoch: 1 })] }, 1)
      .on("acquired_via = 'handover'", { rowCount: 1 })
      .on('editor_sessions', { rowCount: 1 })
      .on('FROM draft_locks l', { rows: [lockRow({ owner_admin_id: 'admin-2', acquired_via: 'handover' })] })

  it('NOT_FOUND when the request is missing', async () => {
    await expect(decideRequest(new FakeClient(), HOLDER, 'nope', 'approve')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('FORBIDDEN when the actor is not the holder', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow()] })
    const err = await decideRequest(c, ASKER, 'req-1', 'approve').catch(e => e)
    expect(err.code).toBe('FORBIDDEN')
    expect(err.request?.id).toBe('req-1')
  })
  it('NOT_PENDING when the effective state is not pending, even if the column is', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow({ status: 'pending', state: 'expired' })] })
    const err = await decideRequest(c, HOLDER, 'req-1', 'decline').catch(e => e)
    expect(err.code).toBe('NOT_PENDING')
    expect(err.request?.status).toBe('expired')
    expect(c.matching("SET status = $2").length).toBe(0)
  })
  it('approve hands the lock over, records it and returns the superseded rows', async () => {
    const c = approveClient()
      .on('SET status = $3', { rows: [{ id: 'req-9' }] })
      .on('ANY($1::uuid[])', { rows: [reqRow({ id: 'req-9', requester_admin_id: 'admin-3', status: 'superseded', state: 'superseded' })] })
    const res = await decideRequest(c, HOLDER, 'req-1', 'approve', '  go ahead ')
    expect(res.lock?.change).toBe('handover')
    expect(res.lock?.lock?.ownerId).toBe('admin-2')
    expect(c.first("acquired_via = 'handover'")?.params[2]).toBe('admin-2')
    expect(c.first('SET status = $2')?.params).toEqual(['req-1', 'approved', 'go ahead', 'admin-1'])
    expect(res.request.status).toBe('approved')
    expect(res.superseded.map(s => s.id)).toEqual(['req-9'])
    expect(c.first('SET status = $3')?.params).toEqual(['product', 'res-1', 'superseded'])
  })
  it('approve with nothing else pending returns no superseded rows', async () => {
    const res = await decideRequest(approveClient(), HOLDER, 'req-1', 'approve')
    expect(res.superseded).toEqual([])
  })
  it('a DraftLockError from handover maps to NOT_PENDING', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow()] }).on('FOR UPDATE OF l', { rows: [lockRow({ owner_admin_id: 'other' })] })
    const err = await decideRequest(c, HOLDER, 'req-1', 'approve').catch(e => e)
    expect(isDraftRequestError(err)).toBe(true)
    expect(err.code).toBe('NOT_PENDING')
    expect(err.request?.status).toBe('superseded')
    expect(c.matching('SET status = $2').length).toBe(0)
  })
  it('rethrows an unexpected error from handover', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow()] })
    c.query.mockImplementationOnce(async () => ({ rows: [reqRow()], rowCount: 1 })).mockImplementationOnce(async () => {
      throw new Error('db down')
    })
    await expect(decideRequest(c, HOLDER, 'req-1', 'approve')).rejects.toThrow('db down')
  })
  it('decline updates status and response without a handover', async () => {
    const c = new FakeClient()
      .on('r.id = $1', { rows: [reqRow()] }, 1)
      .on('r.id = $1', { rows: [reqRow({ status: 'declined', state: 'declined', response: 'busy' })] })
    const res = await decideRequest(c, HOLDER, 'req-1', 'decline', 'busy')
    expect(c.first('SET status = $2')?.params).toEqual(['req-1', 'declined', 'busy', 'admin-1'])
    expect(c.matching("acquired_via = 'handover'").length).toBe(0)
    expect(res.lock).toBeNull()
    expect(res.superseded).toEqual([])
    expect(res.request.response).toBe('busy')
  })
  it('decline stores a blank reply as null', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow()] })
    await decideRequest(c, HOLDER, 'req-1', 'decline', '  ')
    expect(c.first('SET status = $2')?.params[2]).toBeNull()
  })
})

describe('cancelRequest', () => {
  it('NOT_FOUND when missing', async () => {
    await expect(cancelRequest(new FakeClient(), ASKER, 'nope')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('FORBIDDEN unless the actor is the requester', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow()] })
    await expect(cancelRequest(c, HOLDER, 'req-1')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
  it('NOT_PENDING when already settled', async () => {
    const c = new FakeClient().on('r.id = $1', { rows: [reqRow({ state: 'declined', status: 'declined' })] })
    await expect(cancelRequest(c, ASKER, 'req-1')).rejects.toMatchObject({ code: 'NOT_PENDING' })
    expect(c.matching("SET status = 'cancelled'").length).toBe(0)
  })
  it('cancels the requester own pending request', async () => {
    const c = new FakeClient()
      .on('r.id = $1', { rows: [reqRow()] }, 1)
      .on('r.id = $1', { rows: [reqRow({ status: 'cancelled', state: 'cancelled' })] })
    const r = await cancelRequest(c, ASKER, 'req-1')
    expect(r.status).toBe('cancelled')
    expect(c.first("SET status = 'cancelled'")?.params).toEqual(['req-1', 'admin-2'])
  })
})

describe('closePending', () => {
  it('returns [] and skips the select when nothing was pending', async () => {
    const c = new FakeClient()
    expect(await closePending(c, 'product', 'res-1')).toEqual([])
    expect(c.matching('SELECT r.*').length).toBe(0)
    expect(c.first('SET status = $3')?.params).toEqual(['product', 'res-1', 'superseded'])
  })
  it('passes the chosen status', async () => {
    const c = new FakeClient()
    await closePending(c, 'product', 'res-1', 'cancelled')
    expect(c.first('SET status = $3')?.params[2]).toBe('cancelled')
  })
  it('approvedFor marks that requester approved and the rest superseded', async () => {
    const c = new FakeClient()
      .on("SET status = 'approved'", { rows: [{ id: 'a' }] })
      .on('SET status = $3', { rows: [{ id: 'b' }] })
      .on('ANY($1::uuid[])', {
        rows: [reqRow({ id: 'a', status: 'approved', state: 'approved' }), reqRow({ id: 'b', status: 'superseded', state: 'superseded' })],
      })
    const out = await closePending(c, 'product', 'res-1', 'superseded', { requesterId: 'admin-2', by: 'admin-1' })
    expect(c.first("SET status = 'approved'")?.params).toEqual(['product', 'res-1', 'admin-2', 'admin-1'])
    expect(c.first('ANY($1::uuid[])')?.params).toEqual([['a', 'b']])
    expect(out.map(r => [r.id, r.status])).toEqual([['a', 'approved'], ['b', 'superseded']])
  })
  it('approvedFor with no matching pending request still closes the others', async () => {
    const c = new FakeClient()
      .on("SET status = 'approved'", { rows: [] })
      .on('SET status = $3', { rows: [{ id: 'b' }] })
      .on('ANY($1::uuid[])', { rows: [reqRow({ id: 'b', status: 'superseded', state: 'superseded' })] })
    const out = await closePending(c, 'product', 'res-1', 'superseded', { requesterId: 'nobody', by: 'admin-1' })
    expect(out.map(r => r.id)).toEqual(['b'])
  })
})

describe('requestsOn / requestsForDrafts', () => {
  it('requestsOn maps live pending rows', async () => {
    const c = new FakeClient().on('SELECT r.*', { rows: [reqRow(), reqRow({ id: 'req-2' })] })
    const out = await requestsOn(c, 'product', 'res-1')
    expect(out.map(r => r.id)).toEqual(['req-1', 'req-2'])
    expect(c.calls[0].params).toEqual(['product', 'res-1'])
  })
  it('requestsForDrafts short-circuits on no keys', async () => {
    const c = new FakeClient()
    expect(await requestsForDrafts(c, 'admin-1', [])).toEqual([])
    expect(c.calls.length).toBe(0)
  })
  it('requestsForDrafts passes types, ids and the admin', async () => {
    const c = new FakeClient().on('SELECT r.*', { rows: [reqRow()] })
    const out = await requestsForDrafts(c, 'admin-1', [{ type: 'product', id: 'a' }, { type: 'invoice', id: 'b' }])
    expect(out.length).toBe(1)
    expect(c.calls[0].params).toEqual([['product', 'invoice'], ['a', 'b'], 'admin-1'])
  })
})

describe('listRequests', () => {
  const base = { adminId: 'admin-1', box: 'received' as const, types: ['invoice' as const] }

  it('empty types short-circuits', async () => {
    const c = new FakeClient()
    expect(await listRequests(c, { ...base, types: [] })).toEqual([])
    expect(c.calls.length).toBe(0)
  })
  it('adds label, typeLabel and editHref', async () => {
    const c = new FakeClient()
      .on('SELECT r.*', { rows: [reqRow({ resource_type: 'invoice', resource_id: 'res-1' })] })
      .on('FROM orders', { rows: [{ id: 'res-1', label: 'Acme Ltd', ref: null }] })
    const [r] = await listRequests(c, base)
    expect(r.label).toBe('Acme Ltd')
    expect(r.typeLabel).toBe('Invoice')
    expect(r.editHref).toBe('/admin/invoices?view=edit&edit=res-1')
    expect(c.first('FROM orders')?.params).toEqual([['res-1']])
  })
  it('falls back to the type label when the draft has no label row', async () => {
    const c = new FakeClient().on('SELECT r.*', { rows: [reqRow({ resource_type: 'invoice' })] })
    const [r] = await listRequests(c, base)
    expect(r.label).toBe('Invoice')
  })
  it('received filters on the holder, sent on the requester', async () => {
    const c = new FakeClient()
    await listRequests(c, base)
    await listRequests(c, { ...base, box: 'sent' })
    expect(c.calls[0].text).toContain('r.holder_admin_id = $1 AND r.resource_type')
    expect(c.calls[1].text).toContain('r.requester_admin_id = $1 AND r.resource_type')
  })
  it('pendingOnly narrows to live pending rows', async () => {
    const c = new FakeClient()
    await listRequests(c, base)
    await listRequests(c, { ...base, pendingOnly: true })
    expect(c.calls[0].text).not.toContain("r.status = 'pending'")
    expect(c.calls[1].text).toContain("r.status = 'pending' AND r.expires_at > now()")
  })
  it('clamps the limit to 1..200, default 50', async () => {
    const c = new FakeClient()
    await listRequests(c, base)
    await listRequests(c, { ...base, limit: 500 })
    await listRequests(c, { ...base, limit: 0 })
    expect(c.calls.map(x => x.params[2])).toEqual([50, 200, 1])
  })
})

describe('settleRequests', () => {
  it('returns [] when nothing settled', async () => {
    const c = new FakeClient()
    expect(await settleRequests(c)).toEqual([])
    expect(c.matching('SELECT r.*').length).toBe(0)
  })
  it('returns the persisted rows', async () => {
    const c = new FakeClient()
      .on('RETURNING r.id', { rows: [{ id: 'a' }, { id: 'b' }] })
      .on('ANY($1::uuid[])', {
        rows: [reqRow({ id: 'a', status: 'expired', state: 'expired' }), reqRow({ id: 'b', status: 'superseded', state: 'superseded' })],
      })
    const out = await settleRequests(c)
    expect(out.map(r => r.status)).toEqual(['expired', 'superseded'])
    expect(c.first('ANY($1::uuid[])')?.params).toEqual([['a', 'b']])
  })
})
