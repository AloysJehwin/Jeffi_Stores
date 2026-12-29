import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ query: vi.fn<(sql: string, args?: any[]) => Promise<{ rows: any[] }>>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => db }))

import { lastWords, recentMedia, recentMessages } from '@controller/lib/owner-support/incidents/said'
import { MAX_MEDIA } from '@controller/lib/owner-support/incidents/types'

const at = (min: number) => new Date(Date.UTC(2026, 11, 29, 10, min)).toISOString()

beforeEach(() => {
  db.query.mockReset()
  db.query.mockResolvedValue({ rows: [] })
})

describe('recentMessages', () => {
  it('counts a person by their key, else by the conversation', async () => {
    db.query.mockResolvedValue({ rows: [{ source: 'owner', conversation_id: 'c1', person: null, body: 'Hi', channel: 'email', created_at: at(1) }] })
    expect(await recentMessages(72)).toEqual([{ source: 'owner', conversationId: 'c1', person: 'c1', name: null, store: null, channel: 'email', text: 'Hi', at: at(1) }])
    expect(db.query.mock.calls[0][1]).toEqual([72])
  })
})

describe('lastWords', () => {
  it('takes the newest of both inboxes', async () => {
    db.query.mockImplementation(async (sql: string) =>
      sql.includes('owner_support_messages')
        ? { rows: [{ source: 'owner', conversation_id: 'c1', body: 'older', channel: 'chat', created_at: at(1) }] }
        : { rows: [{ source: 'team', conversation_id: 'w1', body: 'newer', channel: 'whatsapp', created_at: at(5) }] }
    )
    expect((await lastWords(['c1'], ['w1']))?.text).toBe('newer')
  })

  it('asks nothing without conversations', async () => {
    expect(await lastWords([], [])).toBeNull()
    expect(db.query).not.toHaveBeenCalled()
  })
})

describe('recentMedia', () => {
  it('lists the files they sent, newest first: WhatsApp by reference, the rest by name', async () => {
    db.query.mockImplementation(async (sql: string) =>
      sql.includes('owner_support_messages')
        ? { rows: [{ id: 'm1', conversation_id: 'c1', created_at: at(2), attachments: [{ name: 'bill.pdf', mime: 'application/pdf', size: 900 }, { name: 'odd.bin' }] }] }
        : {
            rows: [
              { id: 'tm2', conversation_id: 'w1', created_at: at(4), media: { kind: 'video', mime: 'video/mp4', name: 'clip.mp4', size: 4000, ref: 'r2' } },
              { id: 'tm1', conversation_id: 'w1', created_at: at(1), media: { kind: 'image', mime: 'image/jpeg', name: 'gone.jpg' } },
            ],
          }
    )
    expect(await recentMedia(['c1'], ['w1'])).toEqual([
      { kind: 'video', mime: 'video/mp4', name: 'clip.mp4', size: 4000, source: 'team', conversationId: 'w1', messageId: 'tm2' },
      { kind: 'document', mime: 'application/pdf', name: 'bill.pdf', size: 900, source: 'owner', conversationId: 'c1', messageId: null },
      { kind: 'document', mime: null, name: 'odd.bin', size: null, source: 'owner', conversationId: 'c1', messageId: null },
    ])
    expect(db.query.mock.calls.every(([sql]) => sql.includes("interval '24 hours'"))).toBe(true)
  })

  it(`keeps at most ${MAX_MEDIA}`, async () => {
    db.query.mockResolvedValue({ rows: [{ id: 'm1', conversation_id: 'c1', created_at: at(1), attachments: Array.from({ length: 9 }, (_, i) => ({ name: `p${i}.png`, mime: 'image/png' })) }] })
    expect(await recentMedia(['c1'], [])).toHaveLength(MAX_MEDIA)
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})
