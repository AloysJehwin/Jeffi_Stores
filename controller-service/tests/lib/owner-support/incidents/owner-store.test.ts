import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ query: vi.fn<(sql: string, args?: any[]) => Promise<{ rows: any[] }>>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => db }))

import { ownerFile, ownerFileCount, ownerIncidents, ownerReported } from '@controller/lib/owner-support/incidents/owner-store'
import { IID, NOW } from '../../../components/support/incidents/incident-fixtures'

const OTHER = '77777777-7777-4777-8777-777777777777'
const at = (d: number) => new Date(Date.UTC(2026, 11, d)).toISOString()

beforeEach(() => {
  db.query.mockReset()
  db.query.mockResolvedValue({ rows: [] })
})

describe('ownerIncidents', () => {
  it('lists their reports newest first, each with only what they added', async () => {
    db.query.mockImplementation(async (sql: string) =>
      sql.includes('support_incident_reports r JOIN')
        ? {
            rows: [
              { id: IID, number: 7, title: 'Checkout fails', area: 'checkout', status: 'fixed', fixed_at: NOW, reported_at: at(20), excerpt: 'Card fails' },
              { id: OTHER, number: 9, title: 'Logo upload', area: 'design', status: 'new', fixed_at: null, reported_at: at(27), excerpt: null },
            ],
          }
        : {
            rows: [
              { id: 'e1', incident_id: IID, body: 'Still broken', file: null, created_at: at(21) },
              { id: 'e2', incident_id: IID, body: null, file: { name: 'shot.png', mime: 'image/png', size: 20, key: 'hidden' }, created_at: at(22) },
            ],
          }
    )
    const out = await ownerIncidents('o1')
    expect(out.map(i => i.number)).toEqual([9, 7])
    expect(out[1]).toEqual({
      id: IID, number: 7, title: 'Checkout fails', area: 'checkout', status: 'fixed', reportedAt: at(20), fixedAt: NOW, excerpt: 'Card fails',
      additions: [
        { id: 'e1', body: 'Still broken', at: at(21), file: null },
        { id: 'e2', body: null, at: at(22), file: { name: 'shot.png', mime: 'image/png', size: 20 } },
      ],
    })
    expect(out[0].additions).toEqual([])
    expect(db.query.mock.calls[1][0]).toContain("kind = 'owner_note' AND owner_id = $1")
    expect(db.query.mock.calls[1][1]).toEqual(['o1', [IID, OTHER]])
  })

  it('asks once when they reported nothing', async () => {
    expect(await ownerIncidents('o1')).toEqual([])
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})

describe('owner access', () => {
  it('counts only reports their conversation names them on, again on every read', async () => {
    await ownerIncidents('o1')
    await ownerReported('o1', IID)
    await ownerFile('o1', IID, 'e2')
    const [list, reported, file] = db.query.mock.calls.map(c => String(c[0]))
    for (const [sql, p] of [[list, '$1'], [reported, '$1'], [file, '$3']]) {
      expect(sql).toContain(`r.owner_id = ${p} AND COALESCE(`)
      expect(sql).toContain("r.channel IN ('chat', 'email')")
      expect(sql).toContain('o.phone_verified_at IS NOT NULL')
      expect(sql).not.toMatch(/tenant_kyc|store_profile/)
    }
  })

  it('opens only their own file on a report of theirs', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ file: { name: 'shot.png', mime: 'image/png', size: 20, key: 'support-incidents/i/owner/k' } }] })
    expect(await ownerFile('o1', IID, 'e2')).toEqual({ key: 'support-incidents/i/owner/k', name: 'shot.png', mime: 'image/png', size: 20 })
    const [sql, args] = db.query.mock.calls[0]
    expect(sql).toContain("e.kind = 'owner_note' AND e.owner_id = $3")
    expect(sql).toContain('r.owner_id = $3')
    expect(args).toEqual(['e2', IID, 'o1'])
    expect(await ownerFile('o1', IID, 'e3')).toBeNull()
  })

  it('counts their files and knows what they reported', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ n: 3 }] })
    expect(await ownerFileCount('o1', IID)).toBe(3)
    expect(db.query.mock.calls[0][1]).toEqual([IID, 'o1'])
    db.query.mockResolvedValueOnce({ rows: [{ number: '7', status: 'fixing', tenant_id: 't2' }] })
    expect(await ownerReported('o1', IID)).toEqual({ number: 7, status: 'fixing', tenantId: 't2' })
    // The store their report was for, while it is still theirs.
    expect(String(db.query.mock.calls.at(-1)![0])).toContain('ot.owner_id = $1 AND ot.tenant_id = r.tenant_id')
    db.query.mockResolvedValueOnce({ rows: [{ number: '7', status: 'fixing', tenant_id: null }] })
    expect(await ownerReported('o1', IID)).toEqual({ number: 7, status: 'fixing', tenantId: null })
    expect(await ownerReported('o1', OTHER)).toBeNull()
  })
})
