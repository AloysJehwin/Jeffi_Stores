import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: m.queryOne }))

import { contactSessionIds, sameContactSql, threadSessionIds } from '@/lib/whatsapp/thread'
import { likePattern, newestHits, searchChatMessages, snippetAround } from '@/lib/whatsapp/search'
import { extractLinks, listChatMedia } from '@/lib/whatsapp/media'

const S = { id: 's2', user_id: 'u1', contact_phone: '+91 98100 00000' }

beforeEach(() => {
  m.queryMany.mockReset()
  m.queryOne.mockReset()
})

describe('contactSessionIds', () => {
  it('matches on the account or the last 10 digits, oldest first, and always includes the session', async () => {
    m.queryMany.mockResolvedValue([{ id: 's1' }, { id: 's2' }])
    expect(await contactSessionIds(S)).toEqual(['s1', 's2'])
    const [sql, params] = m.queryMany.mock.calls[0]
    expect(sql).toContain('ORDER BY created_at, id')
    expect(params).toEqual(['s2', 'u1', '9810000000'])
  })

  it('adds the session when the query missed it, and skips the query without any key', async () => {
    m.queryMany.mockResolvedValue([{ id: 's1' }])
    expect(await contactSessionIds(S)).toEqual(['s1', 's2'])
    m.queryMany.mockClear()
    expect(await contactSessionIds({ id: 'x', user_id: null, contact_phone: '12' })).toEqual(['x'])
    expect(m.queryMany).not.toHaveBeenCalled()
  })

  it('threadSessionIds starts from an id', async () => {
    m.queryOne.mockResolvedValue(S)
    m.queryMany.mockResolvedValue([{ id: 's2' }])
    expect(await threadSessionIds('s2')).toEqual(['s2'])
    m.queryOne.mockResolvedValue(null)
    expect(await threadSessionIds('gone')).toEqual(['gone'])
  })

  it('sameContactSql compares the account and the last 10 digits', () => {
    const sql = sameContactSql('s', 'n')
    expect(sql).toContain('n.user_id = s.user_id')
    expect(sql).toContain('right(regexp_replace(n.contact_phone')
  })
})

describe('search', () => {
  it('escapes LIKE wildcards', () => {
    expect(likePattern(' 50%_off ')).toBe('%50\\%\\_off%')
  })

  it('cuts about 80 characters around the match', () => {
    expect(snippetAround('short text', 'text')).toBe('short text')
    const long = `${'a'.repeat(100)} needle ${'b'.repeat(100)}`
    const s = snippetAround(long, 'needle')
    expect(s).toContain('needle')
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true)
    expect(s.replace(/…/g, '').length).toBeLessThanOrEqual(80)
  })

  it('searches the whole thread without deleted messages', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 's1' }, { id: 's2' }])
    m.queryMany.mockResolvedValueOnce([{ id: 'm1', session_id: 's1', sender: 'user', message: 'the Needle here', created_at: '2026-12-01T08:00:00Z' }])
    const hits = await searchChatMessages(S, 'needle')
    expect(hits).toEqual([{ messageId: 'm1', sessionId: 's1', sender: 'customer', snippet: 'the Needle here', at: '2026-12-01T08:00:00.000Z' }])
    const [sql, params] = m.queryMany.mock.calls[1]
    expect(sql).toContain('deleted_at IS NULL')
    expect(sql).toContain('LIMIT 50')
    expect(params).toEqual([['s1', 's2'], '%needle%'])
  })

  it('newestHits keys the newest match by chat and skips an empty search', async () => {
    expect((await newestHits(['a'], '  ')).size).toBe(0)
    expect(m.queryMany).not.toHaveBeenCalled()
    m.queryMany.mockResolvedValue([{ chat_id: 'a', id: 'm1', session_id: 'a', sender: 'admin', message: 'hello', created_at: '2026-12-01T08:00:00Z' }])
    const out = await newestHits(['a', 'b'], 'hell')
    expect(out.get('a')?.messageId).toBe('m1')
    expect(out.has('b')).toBe(false)
  })
})

describe('media', () => {
  it('extracts http(s) links without trailing punctuation or repeats', () => {
    expect(extractLinks('see https://a.in/x, and (https://b.in/y). again https://a.in/x')).toEqual(['https://a.in/x', 'https://b.in/y'])
    expect(extractLinks('no links')).toEqual([])
  })

  it('media lists image and video attachments with signed same-origin urls and pages by time', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 's2' }])
    const row = (i: number) => ({ message_id: `m${i}`, sender: 'customer', message: 'cap', created_at: `2026-12-0${i}T08:00:00Z`, att: { id: `a${i}`, kind: 'image', mime: 'image/jpeg', name: 'p.jpg', size: 10, width: 1, height: 1, duration: null, thumb: true, transcript: null } })
    m.queryMany.mockResolvedValueOnce([row(3), row(2), row(1)])
    const out = await listChatMedia(S, { kind: 'media', limit: 2 })
    expect(m.queryMany.mock.calls[1][0]).toContain(`a.kind IN ('image', 'video')`)
    expect(out.items).toHaveLength(2)
    expect(out.items[0].attachment).toMatchObject({ id: 'a3', url: '/api/support/attachments/a3', thumbUrl: '/api/support/attachments/a3?thumb=1' })
    expect(out.nextBefore).toBe('2026-12-02T08:00:00.000Z')
  })

  it('docs filter to files, and the last page has no cursor', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 's2' }])
    m.queryMany.mockResolvedValueOnce([])
    const out = await listChatMedia(S, { kind: 'docs', before: '2026-12-01T00:00:00Z' })
    expect(m.queryMany.mock.calls[1][0]).toContain(`('pdf', 'doc', 'other', 'audio')`)
    expect(m.queryMany.mock.calls[1][1][1]).toBe('2026-12-01T00:00:00.000Z')
    expect(out).toEqual({ items: [], nextBefore: null })
  })

  it('links gives one item per URL in a message', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 's2' }])
    m.queryMany.mockResolvedValueOnce([{ id: 'm1', sender: 'admin', message: 'a https://x.in b https://y.in', created_at: '2026-12-01T08:00:00Z' }])
    const out = await listChatMedia(S, { kind: 'links' })
    expect(out.items.map(i => i.link)).toEqual(['https://x.in', 'https://y.in'])
    expect(out.items[0]).toMatchObject({ messageId: 'm1', attachment: null, sender: 'admin' })
    expect(out.nextBefore).toBeNull()
  })
})
