import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne }))
vi.mock('@/lib/whatsapp/reminders', () => ({ chatName: vi.fn(async () => 'Ravi') }))

import { alertPreview, alertStaffOfWaMessage, clearWaAlerts } from '@/lib/whatsapp/alerts'

beforeEach(() => {
  vi.resetAllMocks()
  m.query.mockResolvedValue({ rows: [] })
})

const session = { id: 's1', assigned_admin_id: null } as any
const message = (over: Record<string, unknown> = {}) => ({ id: 'm1', text: 'hello there', attachments: [], payloads: [], ...over }) as any

describe('alertPreview', () => {
  it('uses the text, else what the message carries', () => {
    expect(alertPreview(message())).toBe('hello there')
    expect(alertPreview(message({ text: '', attachments: [{ kind: 'image' }] }))).toBe('Photo')
    expect(alertPreview(message({ text: '', attachments: [{ kind: 'audio' }] }))).toBe('Voice message')
    expect(alertPreview(message({ text: '', attachments: [{ kind: 'pdf' }] }))).toBe('Document')
    expect(alertPreview(message({ text: '', payloads: [{ type: 'cart' }] }))).toBe('Cart')
    expect(alertPreview(message({ text: 'x'.repeat(300) })).length).toBeLessThanOrEqual(100)
  })
})

describe('alertStaffOfWaMessage', () => {
  it('marks the old unread alert read, then inserts a fresh one for everyone with the scope', async () => {
    m.queryOne.mockResolvedValue({ n: '3' })
    await alertStaffOfWaMessage(session, message())
    const [mark, insert] = m.query.mock.calls
    expect(mark[0]).toContain('SET is_read = true')
    expect(mark[1]).toEqual(['s1', null])
    expect(insert[0]).toContain('INSERT INTO admin_notifications')
    expect(insert[1]).toEqual(['Ravi: 3 new messages', 'hello there', '/admin/whatsapp?c=s1', 's1', null])
  })
  it('a single message is titled with the name only; an assigned chat alerts that admin', async () => {
    m.queryOne.mockResolvedValue({ n: '1' })
    await alertStaffOfWaMessage({ ...session, assigned_admin_id: 'a1' }, message())
    expect(m.query.mock.calls[1][1][0]).toBe('Ravi')
    expect(m.query.mock.calls[1][1][4]).toBe('a1')
  })
})

describe('clearWaAlerts', () => {
  it('marks the chat\'s whatsapp_message rows read', async () => {
    await clearWaAlerts('s1')
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining("type = 'whatsapp_message'"), ['s1'])
  })
})
