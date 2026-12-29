// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): "Cancel" on the new purchase order page. The page makes the draft as it
// opens, so an order that was empty then leaves nothing; one with content goes back to it.
import crypto from 'crypto'
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('cancelling a new purchase order (real DB)', () => {
  let OPEN: (req: any) => Promise<Response>
  let CLOSE: (req: any, ctx: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  const ids: string[] = []
  // As the page holds them: one empty line until something is picked.
  const blank = { id: 'l1', product_id: '', product_name: '', quantity: '1', line_total_incl_gst: '' }
  const item = { ...blank, product_id: crypto.randomUUID(), product_name: 'Hammer' }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    OPEN = (await import('@admin/app/api/(admin)/admin/editor-sessions/route')).POST as any
    CLOSE = (await import('@admin/app/api/(admin)/admin/editor-sessions/[id]/close/route')).POST as any
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
  })
  afterEach(async () => {
    await db.query(`DELETE FROM editor_sessions WHERE resource_type = 'po_new' AND resource_id = ANY($1::uuid[])`, [ids])
    await db.query(`DELETE FROM draft_locks WHERE resource_type = 'po_new' AND resource_id = ANY($1::uuid[])`, [ids])
    await db.query(`DELETE FROM po_drafts WHERE id = ANY($1::uuid[])`, [ids])
  })
  afterAll(async () => {
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  async function draft(lines: unknown[], notes: string | null = null) {
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO po_drafts (admin_id, notes, line_items) VALUES ($1, $2, $3::jsonb) RETURNING id`,
      [FIXTURES.adminId, notes, JSON.stringify(lines)]
    )
    ids.push(row!.id)
    return row!.id
  }
  /** Opens the page's session, saves as the autosave does, cancels; what is left of the draft. */
  async function editAndCancel(id: string, saved: { lines: unknown[]; notes?: string }) {
    const open = await OPEN(await apiRequest('POST', 'http://localhost/api/admin/editor-sessions', { sid, body: { resource_type: 'po_new', resource_id: id } }) as any)
    expect(open.status).toBe(200)
    const { session_id } = await open.json()
    await db.query(`UPDATE po_drafts SET status = 'draft', notes = $2, line_items = $3::jsonb WHERE id = $1`, [id, saved.notes ?? null, JSON.stringify(saved.lines)])
    const close = await CLOSE(
      await apiRequest('POST', `http://localhost/api/admin/editor-sessions/${session_id}/close`, { sid, body: { action: 'cancel' } }) as any,
      { params: Promise.resolve({ id: session_id }) }
    )
    expect(close.status).toBe(200)
    return db.queryOne<{ notes: string | null; line_items: unknown[] }>(`SELECT notes, line_items FROM po_drafts WHERE id = $1`, [id])
  }

  it.each([
    ['nothing filled in', [blank], undefined],
    ['an item', [item], undefined],
    ['a note only', [blank], 'Call before delivery'],
  ])('a new order leaves nothing: %s', async (_what, lines, notes) => {
    const id = await draft([])
    expect(await editAndCancel(id, { lines, notes })).toBeNull()
    // Nor a row in the Drafts list, which shows open locks.
    expect(await db.queryOne(`SELECT 1 FROM draft_locks WHERE resource_type = 'po_new' AND resource_id = $1 AND closed_at IS NULL`, [id])).toBeNull()
  })

  it('an empty draft left behind earlier goes too', async () => {
    expect(await editAndCancel(await draft([blank]), { lines: [item] })).toBeNull()
  })

  it.each([
    ['an item', [item], null],
    ['a note', [blank], 'Reorder in May'],
  ])('an order with content goes back to it: %s', async (_what, lines, notes) => {
    expect(await editAndCancel(await draft(lines, notes), { lines: [blank, blank], notes: 'changed' })).toEqual({ notes, line_items: lines })
  })
})
