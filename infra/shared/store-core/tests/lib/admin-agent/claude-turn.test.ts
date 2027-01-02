import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn(), aiChatStream: vi.fn(), activeTextProvider: vi.fn(async () => 'anthropic'), chatPriceInr: async () => 0 }))
vi.mock('@/lib/shared/rag', () => ({ findSimilar: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<object>()), resolveTenantId: vi.fn(async () => null) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => null) }))

import { runTurn, STORE_KIT } from '@/lib/admin-agent/turn'
import { FIND_TOOLS, foundTools, planTools } from '@/lib/admin-agent/tool-loading'
import { LOADED_TOOLS } from '@/lib/admin-agent/store-prompt'
import { TOOL_SCOPES } from '@/lib/admin-agent/permissions'
import { isGreeting } from '@/lib/admin-agent/greeting'
import { aiChat, aiChatStream } from '@/lib/shared/ai-client'
import { findSimilar } from '@/lib/shared/rag'
import { query, queryMany } from '@/lib/shared/db'

const scopes = [...new Set(Object.values(TOOL_SCOPES).flatMap(v => v.split('+')))]
const admin = { adminId: 'a1', role: 'super_admin', scopes }
const turn = (userMessage: string, extra: object = {}, emit: any = null) =>
  runTurn({ admin, conversationId: 'c1', userMessage, pageContext: null, cookieHeader: '', ...extra } as any, emit, undefined)
const answer = (o: object) => ({ content: '', provider: 'anthropic', model: 'claude', ...o }) as any
// The request object is reused between rounds: each is copied as it was sent.
let sent: any[] = []
const replies = (...rs: object[]) => {
  sent = []
  const queue = rs.map(answer)
  const next = async (req: any) => (sent.push(structuredClone(req)), queue.shift())
  vi.mocked(aiChat).mockReset().mockImplementation(next as any)
  vi.mocked(aiChatStream).mockReset().mockImplementation((async (req: any, o: any) => {
    const r = await next(req)
    for (const tc of r.toolCalls ?? []) o.onEvent({ type: 'tool_call', id: tc.id, name: tc.name })
    return r
  }) as any)
}
const history = (...rows: object[]) => vi.mocked(queryMany).mockReset().mockResolvedValue(rows as any)

beforeEach(() => {
  vi.mocked(query).mockReset().mockResolvedValue({ rows: [], rowCount: 1 } as any)
  vi.mocked(findSimilar).mockReset().mockResolvedValue([])
  history({ role: 'user', content: 'cancel order ORD-1' })
})

describe("the assistant's turn on Claude", () => {
  it('describes the everyday tools only and names every other one', async () => {
    replies({ content: 'ok' })
    await turn('cancel order ORD-1')
    const tools = sent[0].tools as any[]
    const loaded = tools.filter(t => !t.deferred).map(t => t.function.name)
    expect(new Set(loaded)).toEqual(new Set([...LOADED_TOOLS, FIND_TOOLS]))
    const index = tools.find(t => t.function.name === FIND_TOOLS).function.description as string
    const later = tools.filter(t => t.deferred).map(t => t.function.name)
    expect(later).toContain('render_ui_more')
    // Nothing is lost: each tool of the kit is either described or listed.
    for (const t of STORE_KIT.tools) expect(loaded.includes(t.name) || (later.includes(t.name) && index.includes(t.name)), t.name).toBe(true)
    // What is sent in full stays small.
    expect(JSON.stringify(tools.filter(t => !t.deferred)).length).toBeLessThan(12_000)
  })

  it('loads a tool on request without showing, storing or counting it', async () => {
    replies({ toolCalls: [{ id: 't1', name: FIND_TOOLS, arguments: { names: ['propose_cancel_order'] } }], providerState: { provider: 'anthropic', content: [] } }, { content: 'Done' })
    const events: string[] = []
    const r = await turn('cancel order ORD-1', {}, (e: string, d: any) => events.push(`${e}:${d?.name ?? ''}`))
    expect(sent[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 't1', toolReferences: ['propose_cancel_order'] })
    expect(events.some(e => e.includes(FIND_TOOLS))).toBe(false)
    expect(r.body).toMatchObject({ message: 'Done', toolCalls: [] })
  })

  it('carries tools used in earlier turns along, loaded before their calls', async () => {
    history(
      { role: 'user', content: 'pnl' },
      { role: 'assistant', content: 'Here', tool_calls: [{ id: 'x1', tool: 'get_pl_summary', input: {}, output: { a: 1, b: null } }, { id: 'x2', tool: 'search_products', input: {}, output: 'none' }] },
      { role: 'user', content: 'and last month?' }
    )
    replies({ content: 'ok' })
    await turn('and last month?')
    const m = sent[0].messages.filter((x: any) => x.role !== 'system')
    expect(m.map((x: any) => x.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'tool', 'tool', 'assistant', 'user'])
    expect(m[1].tool_calls[0].function).toEqual({ name: FIND_TOOLS, arguments: { names: ['get_pl_summary'] } })
    expect(m[2].toolReferences).toEqual(['get_pl_summary'])
    expect(m[4].content).toBe('{"a":1}')
  })

  it('keeps this turn’s own context behind the message, so the next turn finds the same start', async () => {
    vi.mocked(findSimilar).mockResolvedValue([{ source_table: 'products', source_id: 'p1', content: 'x'.repeat(900) }] as any)
    replies({ content: 'ok' })
    await turn('cancel order ORD-1')
    const user = sent[0].messages.at(-1)
    expect(user.content.slice(0, user.stableChars)).toBe('cancel order ORD-1')
    expect(user.content).toContain('[products:p1]')
    expect(user.content.length).toBeLessThan(700)
    expect(vi.mocked(findSimilar).mock.calls[0][1]).toMatchObject({ limit: 6 })
    // The first system part has no store in it; the second has.
    const [shared, own] = sent[0].messages
    expect(shared.content).not.toContain('Today is')
    expect(own.content).toContain('Today is')
  })

  it('answers a first hello with the small model, no tools and no store data', async () => {
    history({ role: 'user', content: 'hi' })
    replies({ content: 'Hi!' })
    await turn('hi')
    expect(sent[0]).toMatchObject({ modelHint: 'fast', tools: undefined })
    expect(sent[0].messages.map((m: any) => m.role)).toEqual(['system', 'user'])
    expect(JSON.stringify(sent[0].messages).length).toBeLessThan(3000)
    expect(findSimilar).not.toHaveBeenCalled()
    // In a running conversation it may mean more.
    history({ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'hi' })
    replies({ content: 'Hi!' })
    await turn('hi')
    expect(sent[0].modelHint).toBe('agent')
  })

  it('gives another provider that takes over the tools it asks for', async () => {
    replies({ provider: 'azure', toolCalls: [{ id: 't1', name: FIND_TOOLS, arguments: { names: ['get_pl_summary'] } }] }, { provider: 'azure', content: 'ok' })
    await turn('profit?')
    const names = sent[1].tools.map((t: any) => t.function.name)
    expect(names).toContain('get_pl_summary')
    expect(sent[1].tools.some((t: any) => t.deferred)).toBe(false)
  })
})

describe('tool loading', () => {
  const def = (name: string, description = 'd') => ({ type: 'function' as const, function: { name, description, parameters: { type: 'object' } } })

  it('describes everything when little would wait', () => {
    const p = planTools([def('a'), def('b')], { loaded: new Set(['a']) })
    expect(p.defs.map(d => d.function.name)).toEqual(['a', 'b'])
    expect(p.deferred.size).toBe(0)
  })

  it('takes exact names, and the closest for a wrong one', () => {
    const { deferred } = planTools([def('a'), def('propose_cancel_order', 'x'.repeat(4000)), def('list_coupons')], { loaded: new Set(['a']) })
    expect(foundTools({ names: ['list_coupons'] }, deferred)).toEqual(['list_coupons'])
    expect(foundTools({ names: ['cancel_order'] }, deferred)).toEqual(['propose_cancel_order'])
    expect(foundTools({ names: ['weather'] }, deferred)).toEqual([])
    expect(foundTools({}, deferred)).toEqual([])
  })
})

describe('isGreeting', () => {
  it.each(['hi', 'Hello!', 'hey there', 'Good morning', 'vanakkam', 'வணக்கம்', 'नमस्ते 🙏', 'Hola', 'guten Tag'])('%s', t => expect(isGreeting(t)).toBe(true))
  it.each(['hi, todays orders', 'ok', 'yes', 'thanks', 'hide product 4', 'high stock items', ''])('not: %s', t => expect(isGreeting(t)).toBe(false))
})
