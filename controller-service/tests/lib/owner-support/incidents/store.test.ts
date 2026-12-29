import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ query: vi.fn<(sql: string, args?: any[]) => Promise<{ rows: any[] }>>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => db }))

import {
  addReport,
  createIncident,
  decodeCursor,
  encodeCursor,
  fileKey,
  listIncidents,
  markNotified,
  PAGE_SIZE,
  toReport,
  updateIncident,
} from '@controller/lib/owner-support/incidents/store'
import { MAX_EXCERPT, MAX_MEDIA, OPEN_STATUSES } from '@controller/lib/owner-support/incidents/types'
import { IID, NOW } from '../../../components/support/incidents/incident-fixtures'

const actor = { id: 'c-1', name: 'Test Member' }
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const row = (o: Record<string, unknown> = {}) => ({
  id: IID, number: 7, title: 'Checkout fails', area: 'checkout', detail: null, severity: 'major', status: 'investigating', owner_controller_user_id: null,
  owner_name: null, owner_email: null, report_count: 1, untold_count: 1, first_reported_at: NOW, answered_at: NOW, fixed_at: null, closed_at: null,
  notified_at: null, created_at: NOW, updated_at: NOW, updated_key: '2026-12-29T10:00:00.123456Z', ...o,
})
const calls = (part: string) => db.query.mock.calls.filter(([sql]) => sql.includes(part))
const mainUpdate = () => db.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE support_incidents SET') && !sql.startsWith('UPDATE support_incidents SET updated_at'))

beforeEach(() => {
  db.query.mockReset()
  db.query.mockResolvedValue({ rows: [] })
})

describe('cursor', () => {
  it('keeps the change time to the microsecond', () => {
    expect(decodeCursor(encodeCursor('2026-12-29T10:11:12.123456Z', IID))).toEqual({ at: '2026-12-29T10:11:12.123456Z', id: IID })
  })

  it.each([[null], [''], ['bm9wZQ'], [encodeCursor('later', IID)], [encodeCursor(NOW, 'not-a-uuid')]])('ignores a bad cursor %#', c => {
    expect(decodeCursor(c)).toBeNull()
  })
})

describe('listIncidents', () => {
  beforeEach(() => {
    db.query.mockImplementation(async (sql: string) => {
      if (sql.includes('GROUP BY status')) return { rows: [{ status: 'new', n: 2 }, { status: 'fixed', n: 1 }, { status: 'closed', n: 4 }] }
      if (sql.includes('percentile_cont')) return { rows: [{ open: 2, critical: 1, answer_minutes: 12.4, fix_minutes: null }] }
      return { rows: Array.from({ length: PAGE_SIZE + 1 }, (_, i) => row({ id: uuid(i), updated_key: `2026-12-29T10:00:00.${String(999999 - i).padStart(6, '0')}Z` })) }
    })
  })

  it('filters, pages and counts', async () => {
    const out = await listIncidents({ status: 'open', severity: 'critical', area: 'checkout', q: '50%_off', cursor: null })
    const [sql, args] = calls('ORDER BY i.updated_at DESC')[0]
    expect(sql).toContain('i.status = ANY($1::text[])')
    expect(sql).toContain('(i.title ILIKE $4 OR i.detail ILIKE $4)')
    expect(sql).toContain(`LIMIT ${PAGE_SIZE + 1}`)
    expect(args).toEqual([OPEN_STATUSES, 'critical', 'checkout', '%50\\%\\_off%'])
    expect(out.incidents).toHaveLength(PAGE_SIZE)
    expect(decodeCursor(out.nextCursor)).toEqual({ at: '2026-12-29T10:00:00.999970Z', id: uuid(PAGE_SIZE - 1) })
    expect(out.counts).toEqual({ open: 2, all: 7, new: 2, fixed: 1, closed: 4 })
    expect(out.cards).toEqual({ open: 2, critical: 1, answerMinutes: 12, fixMinutes: null })
  })

  it('finds by number and continues after the cursor', async () => {
    await listIncidents({ status: 'all', q: '#12', cursor: encodeCursor('2026-12-29T10:00:00.5Z', IID) })
    const [sql, args] = calls('ORDER BY i.updated_at DESC')[0]
    expect(sql).not.toContain('i.status')
    expect(sql).toContain('OR i.number = $2')
    expect(sql).toContain('(i.updated_at, i.id) < ($3::timestamptz, $4::uuid)')
    expect(args).toEqual(['%#12%', 12, '2026-12-29T10:00:00.5Z', IID])
  })

  it('has no next page at the end', async () => {
    db.query.mockImplementation(async (sql: string) => ({ rows: sql.includes('ORDER BY i.updated_at DESC') ? [row()] : [] }))
    const out = await listIncidents({ status: 'fixed' })
    expect(calls('ORDER BY i.updated_at DESC')[0][1]).toEqual(['fixed'])
    expect(out.nextCursor).toBeNull()
    expect(out.cards).toEqual({ open: 0, critical: 0, answerMinutes: null, fixMinutes: null })
  })
})

describe('reports', () => {
  it('maps the files a report kept and skips broken ones', () => {
    const r = toReport({
      id: 'r1', source: 'team', conversation_id: 'w1', channel: 'whatsapp', person_name: 'Lead Person', reported_at: NOW, notify_state: 'refused', notify_error: 'opted_out', notified_at: NOW,
      media: [
        { conversationId: 'w1', messageId: 'm1', mime: 'video/mp4', name: 'a.mp4', size: 10, source: 'team' },
        { name: 'no conversation' },
        null,
        { conversationId: 'c1', mime: 'application/x-unknown', name: 'x.bin', source: 'owner' },
      ],
    })
    expect(r.media).toEqual([
      { kind: 'video', mime: 'video/mp4', name: 'a.mp4', size: 10, source: 'team', conversationId: 'w1', messageId: 'm1' },
      { kind: 'document', mime: 'application/x-unknown', name: 'x.bin', size: null, source: 'owner', conversationId: 'c1', messageId: null },
    ])
    expect(r.notify).toEqual({ state: 'refused', error: 'opted_out', at: NOW })
    expect(r.reporter).toBe('c:w1')
    expect(toReport({ id: 'r3', source: 'team', conversation_id: 'w1', channel: 'whatsapp', reported_at: NOW, reporter: 'p:919800000001' }).reporter).toBe('p:919800000001')
    expect(toReport({ id: 'r2', source: 'owner', conversation_id: 'c1', channel: 'chat', reported_at: NOW, media: 'oops' }).media).toEqual([])
  })

  it('adds a conversation once, with its words and at most the allowed files', async () => {
    db.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('INSERT INTO support_incident_reports')) return { rows: [{ id: 'r9' }] }
      if (sql.includes('WHERE r.id = $1')) return { rows: [{ id: 'r9', source: 'team', conversation_id: 'w1', channel: 'whatsapp', reported_at: NOW, media: [] }] }
      return { rows: [] }
    })
    const media = Array.from({ length: MAX_MEDIA + 2 }, (_, i) => ({ kind: 'image' as const, mime: 'image/png', name: `p${i}.png`, size: 1, source: 'team' as const, conversationId: 'w1', messageId: `m${i}` }))
    const input = { source: 'team' as const, conversationId: 'w1', tenantId: null, channel: 'whatsapp' as const, excerpt: 'x'.repeat(MAX_EXCERPT + 50), media, reportedAt: null }
    expect((await addReport(IID, input, actor))?.id).toBe('r9')
    const [sql, args] = calls('INSERT INTO support_incident_reports')[0]
    expect(sql).not.toContain('owner_id')
    expect(args![5]).toHaveLength(MAX_EXCERPT)
    expect(JSON.parse(args![6])).toHaveLength(MAX_MEDIA)
    expect(calls('first_reported_at = LEAST')).toHaveLength(1)
    // The owner comes from the conversation: Help chat, a verified mail, or a verified phone, never a store's details.
    const [owner, ownerArgs] = calls('SET owner_id = COALESCE(')[0]
    expect(owner).toContain("r.channel IN ('chat', 'email')")
    expect(owner).toContain('o.phone_verified_at IS NOT NULL')
    expect(owner).not.toMatch(/tenant_kyc|store_profile/)
    expect(ownerArgs).toEqual(['r9'])

    db.query.mockReset().mockResolvedValue({ rows: [] })
    expect(await addReport(IID, input, actor)).toBeNull()
    expect(calls('first_reported_at = LEAST')).toHaveLength(0)
  })
})

describe('updateIncident', () => {
  const run = async (before: Record<string, unknown>, after: Record<string, unknown>, patch: Parameters<typeof updateIncident>[1]) => {
    let current = row(before)
    db.query.mockImplementation(async (sql: string, args?: any[]) => {
      if (sql.includes('WHERE i.id = $1')) return { rows: [current] }
      if (sql.startsWith('INSERT INTO support_incident_events')) return { rows: [{ id: 'e1', kind: args![1], created_at: NOW }] }
      if (sql.startsWith('UPDATE support_incidents SET') && !sql.startsWith('UPDATE support_incidents SET updated_at')) current = row({ ...before, ...after })
      return { rows: [] }
    })
    return updateIncident(IID, patch, actor)
  }

  it('closing one that was never fixed keeps it unfixed', async () => {
    const r = await run({ status: 'investigating' }, { status: 'closed' }, { status: 'closed' })
    expect(r?.diff).toEqual({ status: { from: 'investigating', to: 'closed' } })
    expect(mainUpdate()![0]).toContain('closed_at = COALESCE(closed_at, now())')
    expect(mainUpdate()![0]).not.toContain('fixed_at')
    expect(calls('UPDATE support_incident_reports')).toHaveLength(0)
  })

  it('a fix stamps its time; a reopen clears both, and who was told', async () => {
    await run({ status: 'fixing' }, { status: 'fixed' }, { status: 'fixed' })
    expect(mainUpdate()![0]).toContain('fixed_at = COALESCE(fixed_at, now())')
    expect(mainUpdate()![0]).toContain('closed_at = NULL')
    expect(calls('UPDATE support_incident_reports')).toHaveLength(0)
    db.query.mockReset()
    await run({ status: 'closed', fixed_at: NOW, closed_at: NOW, notified_at: NOW }, { status: 'investigating' }, { status: 'investigating' })
    expect(mainUpdate()![0]).toContain('fixed_at = NULL')
    expect(mainUpdate()![0]).toContain('closed_at = NULL')
    expect(mainUpdate()![0]).toContain('notified_at = NULL')
    const [told, args] = calls('UPDATE support_incident_reports')[0]
    expect(told).toContain('SET notify_state = NULL, notify_error = NULL, notified_at = NULL WHERE incident_id = $1')
    expect(args).toEqual([IID])
  })

  it('taking a new one up sets when it was answered, and the timeline keeps the name', async () => {
    const r = await run({ status: 'new', answered_at: null }, { owner_controller_user_id: 'u1', owner_name: 'Asha Menon' }, { ownerId: 'u1' })
    expect(mainUpdate()![0]).toContain('answered_at = now()')
    expect(r?.incident.ownerName).toBe('Asha Menon')
    expect(calls('INSERT INTO support_incident_events')[0][1]).toEqual([IID, 'owner', 'Asha Menon', null, 'u1', null, 'c-1', 'Test Member', null])
  })

  it('writes nothing when nothing changed', async () => {
    const r = await run({}, {}, { title: 'Checkout fails', severity: 'major' })
    expect(r?.diff).toEqual({})
    expect(mainUpdate()).toBeUndefined()
    expect(calls('INSERT INTO support_incident_events')).toHaveLength(0)
  })

  it('is null for an unknown incident', async () => {
    expect(await updateIncident(IID, { status: 'fixed' }, actor)).toBeNull()
  })
})

describe('createIncident', () => {
  it('opens with a timeline entry and counts an owner as an answer', async () => {
    db.query.mockImplementation(async (sql: string, args?: any[]) => {
      if (sql.startsWith('INSERT INTO support_incidents')) return { rows: [{ id: IID }] }
      if (sql.startsWith('INSERT INTO support_incident_events')) return { rows: [{ id: 'e1', kind: args![1], created_at: NOW }] }
      if (sql.includes('WHERE i.id = $1')) return { rows: [row()] }
      return { rows: [] }
    })
    const i = await createIncident({ title: 'Checkout fails', area: 'checkout', detail: null, severity: 'major', ownerId: 'u1' }, actor)
    expect(i.id).toBe(IID)
    expect(calls('INSERT INTO support_incidents (')[0][0]).toContain('CASE WHEN $5::uuid IS NULL THEN NULL ELSE now() END')
    expect(calls('INSERT INTO support_incident_events')[0][1]).toEqual([IID, 'opened', 'Checkout fails', null, 'major', null, 'c-1', 'Test Member', null])
  })
})

describe('files and notices', () => {
  it('opens only a stored file of this incident', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ file: { name: 'shot.png', mime: 'image/png', size: 5, key: 'support-incidents/i/x-shot.png' } }] })
    expect(await fileKey(IID, 'e1')).toEqual({ key: 'support-incidents/i/x-shot.png', name: 'shot.png', mime: 'image/png', size: 5 })
    expect(db.query.mock.calls[0][0]).toContain("kind IN ('file', 'owner_note')")
    expect(db.query.mock.calls[0][1]).toEqual(['e1', IID])
    db.query.mockResolvedValueOnce({ rows: [{ file: { name: 'kept by name only' } }] })
    expect(await fileKey(IID, 'e2')).toBeNull()
  })

  it('records how telling went, briefly', async () => {
    await markNotified([], 'sent', null)
    expect(db.query).not.toHaveBeenCalled()
    await markNotified(['r1'], 'failed', 'e'.repeat(400))
    expect(db.query.mock.calls[0][1]).toEqual([['r1'], 'failed', 'e'.repeat(300)])
  })
})
