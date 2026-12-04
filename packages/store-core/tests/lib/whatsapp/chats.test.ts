import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryMany: vi.fn(),
  queryOne: vi.fn(),
  closeSession: vi.fn(),
  getSessionDto: vi.fn(),
  getSessionRow: vi.fn(),
  updateSession: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: m.queryOne }))
vi.mock('@/lib/support/sessions', () => ({
  SESSION_SELECT: 'SELECT s.* FROM support_sessions s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN wa_contacts wc ON wc.phone = s.contact_phone',
  toSessionDto: (r: any) => ({ id: r.id }),
  closeSession: m.closeSession,
  getSessionDto: m.getSessionDto,
  getSessionRow: m.getSessionRow,
  updateSession: m.updateSession,
}))

import { buildListWhere, cleanLabels, decodeCursor, encodeCursor, listWaChats, updateWaChat } from '@/lib/whatsapp/chats'

const base = { adminId: 'a1' }

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})

describe('buildListWhere', () => {
  it('always limits to meta WhatsApp chats and leaves archived ones out', () => {
    const { where, params } = buildListWhere({ ...base, filter: 'all' })
    expect(where).toContain(`s.channel = 'whatsapp' AND s.wa_provider = 'meta'`)
    expect(where).toContain('s.archived_at IS NULL')
    expect(params).toEqual([])
  })

  it('archived shows only archived chats', () => {
    const { where } = buildListWhere({ ...base, filter: 'archived' })
    expect(where).toContain('s.archived_at IS NOT NULL')
    expect(where).not.toContain('s.archived_at IS NULL')
  })

  it('unread means a customer message nobody read', () => {
    const { where } = buildListWhere({ ...base, filter: 'unread' })
    expect(where).toMatch(/um\.sender = 'customer' AND um\.read_at IS NULL/)
  })

  it('mine is bound to the admin, unassigned is open and unassigned', () => {
    const mine = buildListWhere({ ...base, filter: 'mine' })
    expect(mine.where).toContain('s.assigned_admin_id = $1')
    expect(mine.params).toEqual(['a1'])
    const un = buildListWhere({ ...base, filter: 'unassigned' })
    expect(un.where).toContain(`s.assigned_admin_id IS NULL AND s.status = 'open'`)
    expect(un.params).toEqual([])
  })

  it('label and search are parameters, never text; search escapes LIKE wildcards', () => {
    const { where, params } = buildListWhere({ ...base, filter: 'all', label: ' vip ', q: ' 50%_off ' })
    expect(params).toEqual(['vip', '%50\\%\\_off%'])
    expect(where).toContain('$1 = ANY(s.labels)')
    expect(where).toMatch(/s\.contact_name ILIKE \$2/)
    expect(where).toMatch(/wc\.name ILIKE \$2/)
    expect(where).toMatch(/ticket_number ILIKE \$2/)
    expect(where).not.toContain('vip')
  })

  it('a cursor from a pinned chat continues through the pinned ones, then every unpinned chat', () => {
    const cursor = encodeCursor({ p: '2026-12-01 10:00:00.123456+00', t: '2026-12-01 09:00:00+00', id: 'c1' })
    const { where, params } = buildListWhere({ ...base, filter: 'all', cursor })
    expect(params).toEqual(['2026-12-01 09:00:00+00', 'c1', '2026-12-01 10:00:00.123456+00'])
    expect(where).toContain('s.pinned_at IS NULL OR s.pinned_at < $3::timestamptz')
  })

  it('a cursor from an unpinned chat stays among the unpinned ones', () => {
    const cursor = encodeCursor({ p: null, t: '2026-12-01 09:00:00+00', id: 'c1' })
    const { where, params } = buildListWhere({ ...base, filter: 'all', cursor })
    expect(params).toEqual(['2026-12-01 09:00:00+00', 'c1'])
    expect(where).toContain('s.pinned_at IS NULL AND (COALESCE(s.last_message_at, s.created_at) < $1::timestamptz')
    expect(where).toContain('s.id < $2::uuid')
  })

  it('ignores a cursor that is not ours', () => {
    expect(decodeCursor('not-base64-json')).toBeNull()
    expect(decodeCursor(Buffer.from('{"t":1}').toString('base64url'))).toBeNull()
    expect(buildListWhere({ ...base, filter: 'all', cursor: 'zzz' }).params).toEqual([])
  })
})

describe('buildListWhere: one row per contact, marked unread, message search', () => {
  it('hides a session when a newer one of the same customer exists', () => {
    const { where } = buildListWhere({ ...base, filter: 'all' })
    expect(where).toContain('NOT EXISTS (SELECT 1 FROM support_sessions n')
    expect(where).toContain('(n.created_at, n.id) > (s.created_at, s.id)')
    expect(where).toContain('n.user_id = s.user_id')
  })

  it('unread also counts a chat marked unread', () => {
    const { where } = buildListWhere({ ...base, filter: 'unread' })
    expect(where).toContain('s.marked_unread_at IS NOT NULL')
  })

  it('search also looks in the live message text of the contact thread, with wildcards escaped', () => {
    const { where, params } = buildListWhere({ ...base, filter: 'all', q: '50%_off' })
    expect(params).toEqual(['%50\\%\\_off%'])
    expect(where).toContain('sm.deleted_at IS NULL AND sm.message ILIKE $1')
  })
})

describe('listWaChats', () => {
  const counts = { all_n: '5', unread_n: '2', mine_n: '1', unassigned_n: '3', archived_n: '4' }

  it('orders pinned first then latest, one more than the page to know if there is a next', async () => {
    m.queryMany.mockImplementation(async (sql: string) => {
      if (sql.includes('unnest')) return [{ label: 'vip' }, { label: 'wholesale' }]
      return [
        { id: 'a', cur_p: '2026-12-01 10:00:00+00', cur_t: '2026-12-01 08:00:00+00' },
        { id: 'b', cur_p: null, cur_t: '2026-12-01 07:00:00+00' },
        { id: 'c', cur_p: null, cur_t: '2026-12-01 06:00:00+00' },
      ]
    })
    m.queryOne.mockResolvedValue(counts)
    const out = await listWaChats({ ...base, filter: 'all', limit: 2 })
    const listSql = m.queryMany.mock.calls.find(c => !String(c[0]).includes('unnest'))![0] as string
    expect(listSql).toContain('ORDER BY q.pinned_at DESC NULLS LAST, COALESCE(q.last_message_at, q.created_at) DESC, q.id DESC')
    expect(listSql).toContain('LIMIT 3')
    expect(out.chats.map((c: any) => c.id)).toEqual(['a', 'b'])
    expect(decodeCursor(out.nextCursor)).toEqual({ p: null, t: '2026-12-01 07:00:00+00', id: 'b' })
    expect(out.counts).toEqual({ all: 5, unread: 2, mine: 1, unassigned: 3, archived: 4 })
    expect(out.labels).toEqual(['vip', 'wholesale'])
  })

  it('counts only the newest session of each contact, and marked-unread chats as unread', async () => {
    m.queryMany.mockResolvedValue([])
    m.queryOne.mockResolvedValue(counts)
    await listWaChats({ ...base, filter: 'all' })
    const countSql = m.queryOne.mock.calls[0][0] as string
    expect(countSql).toContain('NOT EXISTS (SELECT 1 FROM support_sessions n')
    expect(countSql).toContain('s.marked_unread_at IS NOT NULL')
  })

  it('gives each chat its newest matching message when searching', async () => {
    const hit = { messageId: 'm1', sessionId: 'a', sender: 'customer', snippet: 'a 50% off deal', at: '2026-12-01T08:00:00.000Z' }
    m.queryMany.mockImplementation(async (sql: string) => {
      if (sql.includes('unnest')) return []
      if (sql.includes('DISTINCT ON (c.id)')) return [{ chat_id: 'a', id: 'm1', session_id: 'a', sender: 'customer', message: 'a 50% off deal', created_at: '2026-12-01T08:00:00Z' }]
      return [{ id: 'a', cur_p: null, cur_t: 't' }, { id: 'b', cur_p: null, cur_t: 't' }]
    })
    m.queryOne.mockResolvedValue(counts)
    const out = await listWaChats({ ...base, filter: 'all', q: '50%' })
    expect(out.chats[0]).toMatchObject({ id: 'a', searchHit: hit })
    expect((out.chats[1] as any).searchHit).toBeUndefined()
  })

  it('has no next cursor on the last page and caps the limit', async () => {
    m.queryMany.mockResolvedValue([])
    m.queryOne.mockResolvedValue(null)
    const out = await listWaChats({ ...base, filter: 'unread', limit: 9999 })
    expect(out.nextCursor).toBeNull()
    expect(out.counts.all).toBe(0)
    expect(m.queryMany.mock.calls[0][0]).toContain('LIMIT 101')
  })
})

describe('cleanLabels', () => {
  it('trims, drops blanks and repeats, cuts to 24 characters and keeps ten', () => {
    expect(cleanLabels([' vip ', 'VIP', '', 'x'.repeat(40)])).toEqual(['vip', 'x'.repeat(24)])
    expect(cleanLabels(Array.from({ length: 15 }, (_, i) => `l${i}`))).toHaveLength(10)
  })
})

describe('updateWaChat', () => {
  beforeEach(() => {
    m.updateSession.mockResolvedValue({ id: 's1' })
    m.getSessionRow.mockResolvedValue({ id: 's1' })
    m.getSessionDto.mockResolvedValue({ id: 's1' })
  })

  it('pins, archives, labels and switches the AI through updateSession', async () => {
    await updateWaChat('s1', { pinned: true, archived: false, labels: [' a ', 'a', 'b'], aiEnabled: false })
    const [id, set] = m.updateSession.mock.calls[0]
    expect(id).toBe('s1')
    expect(set.pinned_at).toBeInstanceOf(Date)
    expect(set.archived_at).toBeNull()
    expect(set.labels).toEqual(['a', 'b'])
    expect(set.ai_enabled).toBe(false)
    expect(m.closeSession).not.toHaveBeenCalled()
  })

  it('marks a chat unread with a timestamp and clears it with null', async () => {
    await updateWaChat('s1', { unread: true })
    expect(m.updateSession.mock.calls[0][1].marked_unread_at).toBeInstanceOf(Date)
    await updateWaChat('s1', { unread: false })
    expect(m.updateSession).toHaveBeenLastCalledWith('s1', { marked_unread_at: null })
  })

  it('unpins with null', async () => {
    await updateWaChat('s1', { pinned: false })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { pinned_at: null })
  })

  it('closing goes through closeSession, reopening through updateSession', async () => {
    await updateWaChat('s1', { status: 'closed' })
    expect(m.updateSession).not.toHaveBeenCalled()
    expect(m.closeSession).toHaveBeenCalledWith('s1')
    await updateWaChat('s1', { status: 'open' })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { status: 'open', closed_at: null })
  })

  it('returns null for a chat that is gone', async () => {
    m.updateSession.mockResolvedValue(null)
    expect(await updateWaChat('x', { pinned: true })).toBeNull()
    m.getSessionRow.mockResolvedValue(null)
    expect(await updateWaChat('x', { status: 'closed' })).toBeNull()
  })
})
