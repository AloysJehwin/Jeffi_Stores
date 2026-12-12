// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/call-events', () => ({ RECORDING_KEY: /^recordings\// }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => `••••${p.slice(-4)}` }))

import { eraseContact, scrubRows } from '@controller/lib/outreach/erase'

const PHONE = '+919000000017'
const sqlCalls = (prefix: string) => h.query.mock.calls.filter(c => String(c[0]).trimStart().startsWith(prefix))
const exec = (over: Record<string, unknown>) => ({ inputs: [], started: 0, total: 0, skipped: [], skipped_count: 0, ...over })

describe('scrubRows', () => {
  it('drops every row carrying the number however it was typed, and keeps the others', () => {
    const out = scrubRows(exec({ inputs: [{ phone: '90000 00017' }, { phone: '9876543210', name: 'B' }, { mobile: 9000000017 }, { phone: '+91-90000-00017' }], started: 4, total: 4 }), PHONE)
    expect(out).toMatchObject({ inputs: [{ phone: '9876543210', name: 'B' }], started: 1, total: 1 })
  })

  it('moves started back only by the rows before it, and renumbers or drops the skipped entries', () => {
    const out = scrubRows(
      exec({
        inputs: [{ phone: '9876543210' }, { phone: '9000000017' }, { phone: '9123456780' }, { phone: '09000000017' }],
        started: 2,
        total: 4,
        skipped: [{ row: 0, reason: 'opted_out' }, { row: 1, reason: 'bad_phone' }, { row: 2, reason: 'invalid' }],
        skipped_count: 3,
      }),
      PHONE
    )
    expect(out).toEqual({
      inputs: [{ phone: '9876543210' }, { phone: '9123456780' }],
      started: 1,
      total: 2,
      skipped: [{ row: 0, reason: 'opted_out' }, { row: 1, reason: 'invalid' }],
      skippedCount: 2,
    })
  })

  it('null when no single value is the number (the digits only matched across values)', () => {
    expect(scrubRows(exec({ inputs: [{ phone: '9876543210', rating: '90000', count: '00017' }], started: 1, total: 1 }), PHONE)).toBeNull()
  })
})

describe('eraseContact: workflow executions', () => {
  let contact: Record<string, unknown> | null
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    contact = { id: 'c1', phone: PHONE, showcase_site_id: null }
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT e.id, e.inputs')) {
        return {
          rows: [
            { id: 'x1', ...exec({ inputs: [{ phone: '9000000017', business_name: 'Test Customer' }], started: 1, total: 1 }) },
            { id: 'x2', ...exec({ inputs: [{ phone: '9000000017' }, { phone: '9876543210' }], started: 2, total: 2, skipped: [{ row: 1, reason: 'opted_out' }], skipped_count: 1 }) },
            { id: 'x3', ...exec({ inputs: [{ phone: '9876543210', rating: '90000', count: '00017' }], started: 1, total: 1 }) },
          ],
        }
      }
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: contact ? [contact] : [] }
      return { rows: [], rowCount: 0 }
    })
  })

  it('locks the executions first, deletes one left empty, scrubs the rest, and clears the inbox events', async () => {
    const r = await eraseContact('c1', 'admin:a1')
    expect(r).toEqual({ siteDeleted: false, executions: 2, recordings: 0, images: 0 })
    const order = h.query.mock.calls.map(c => String(c[0]).trimStart())
    expect(order.findIndex(s => s.startsWith('SELECT e.id, e.inputs'))).toBeLessThan(order.findIndex(s => s.startsWith('SELECT id, phone, showcase_site_id')))
    expect(sqlCalls('DELETE FROM workflow_executions')).toEqual([[expect.any(String), ['x1']]])
    expect(sqlCalls('UPDATE workflow_executions')).toEqual([[expect.any(String), ['x2', JSON.stringify([{ phone: '9876543210' }]), 1, 1, JSON.stringify([{ row: 0, reason: 'opted_out' }]), 1]]])
    expect(sqlCalls('DELETE FROM workflow_events')[0][1]).toEqual(['c1'])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
    expect(h.release).toHaveBeenCalled()
  })

  it('null and nothing written when there is no such contact', async () => {
    contact = null
    expect(await eraseContact('c1', 'admin:a1')).toBeNull()
    expect(sqlCalls('ROLLBACK')).toHaveLength(1)
    expect(sqlCalls('DELETE')).toHaveLength(0)
    expect(sqlCalls('UPDATE')).toHaveLength(0)
  })
})
