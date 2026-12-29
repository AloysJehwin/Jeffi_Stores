import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const pool = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))
const engine = vi.hoisted(() => ({ translateInbox: vi.fn<(...a: any[]) => any>(), translateReply: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/support/inbox-translate', () => engine)

import { translateDraft, translateTheirs } from '@controller/lib/owner-support/translate'

const P = { ownerConversationIds: ['oc1'], teamConversationIds: ['tc1'] }

beforeEach(() => {
  vi.clearAllMocks()
  pool.query.mockResolvedValue({ rows: [{ id: 'a1', body: 'मेरा स्टोर धीमा है' }, { id: 'a2', body: 'Store is slow' }] })
  engine.translateInbox.mockResolvedValue({ translations: { a1: 'My store is slow' }, skipped: ['a2'], failed: [], walletEmpty: false })
})

describe('translateTheirs', () => {
  it("reads only their messages of this person's chats, and asks the engines once per message and language", async () => {
    expect(await translateTheirs(P, ['a1', 'a2'], 'en')).toEqual({ translations: { a1: 'My store is slow' }, skipped: ['a2'], walletEmpty: false })
    const [sql, args] = pool.query.mock.calls[0]
    expect(sql).toContain("sender = 'owner' AND kind = 'message'")
    expect(sql).toContain("direction = 'in'")
    expect(args).toEqual([['a1', 'a2'], ['oc1'], ['tc1']])
    expect(engine.translateInbox).toHaveBeenCalledWith([{ id: 'a1', text: 'मेरा स्टोर धीमा है' }, { id: 'a2', text: 'Store is slow' }], 'en')
    // Again: kept from the first time, nothing goes to the engines.
    expect(await translateTheirs(P, ['a1', 'a2'], 'en')).toEqual({ translations: { a1: 'My store is slow' }, skipped: ['a2'], walletEmpty: false })
    expect(engine.translateInbox).toHaveBeenCalledTimes(1)
  })

  it('reports an empty AI wallet and keeps nothing it could not translate', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 'b1', body: 'नमस्ते' }] })
    engine.translateInbox.mockResolvedValue({ translations: {}, skipped: [], failed: ['b1'], walletEmpty: true })
    expect(await translateTheirs(P, ['b1'], 'ta')).toEqual({ translations: {}, skipped: [], walletEmpty: true })
    await translateTheirs(P, ['b1'], 'ta')
    expect(engine.translateInbox).toHaveBeenCalledTimes(2)
  })
})

describe('translateDraft', () => {
  it("is the reply engine's answer", async () => {
    engine.translateReply.mockResolvedValue({ text: 'नमस्ते', same: false, walletEmpty: false })
    expect(await translateDraft('Hello', 'hi')).toEqual({ text: 'नमस्ते', same: false, walletEmpty: false })
    expect(engine.translateReply).toHaveBeenCalledWith('Hello', 'hi')
  })
})
