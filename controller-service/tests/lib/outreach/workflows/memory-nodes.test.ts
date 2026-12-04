import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ aiChat: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ errText: (e: any) => String(e?.message || 'error') }))

import { appendTurns, MEMORY_EXECUTORS, memorySubject } from '@controller/lib/outreach/workflows/nodes/memory'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const ctx = (config: Record<string, unknown>, run: Record<string, unknown> = { subject_type: 'contact', subject_id: 'c1' }) => ({ config, now: NOW, run }) as any
const turn = (i: number) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i}`, at: NOW.toISOString() })

let row: { summary: string | null; turns: unknown[] } | null
let saves: unknown[][]

beforeEach(() => {
  vi.clearAllMocks()
  row = null
  saves = []
  h.query.mockImplementation(async (sql: string, p: unknown[]) => {
    if (sql.includes('SELECT summary, turns')) return { rows: row ? [row] : [] }
    if (sql.includes('INSERT INTO workflow_memory')) {
      saves.push(p)
      row = { summary: p[3] as string | null, turns: JSON.parse(p[4] as string) }
    }
    return { rows: [] }
  })
})

describe('memory subject', () => {
  it('is the run’s contact, or the key the node names when the run has none', () => {
    expect(memorySubject(ctx({ key: 'support' }))).toEqual({ type: 'contact', id: 'c1', key: 'support' })
    expect(memorySubject(ctx({ subjectKey: 'a@b.in' }, { subject_type: 'none', subject_id: null }))).toEqual({ type: 'none', id: 'a@b.in', key: '' })
    expect(memorySubject(ctx({}, { subject_type: 'none', subject_id: null }))).toBeNull()
  })
})

describe('appendTurns', () => {
  const s = { type: 'contact', id: 'c1', key: '' }

  it('keeps every turn up to the limit without a gateway call', async () => {
    row = { summary: null, turns: [turn(0), turn(1)] }
    const m = await appendTurns(s, [{ role: 'user', text: 'm2' }], 4, NOW)
    expect(m.turns.map(t => t.text)).toEqual(['m0', 'm1', 'm2'])
    expect(h.aiChat).not.toHaveBeenCalled()
  })

  it('folds the oldest turns into the summary past the limit, with one gateway call', async () => {
    row = { summary: 'Asked about JS-1001.', turns: [turn(0), turn(1), turn(2), turn(3)] }
    h.aiChat.mockResolvedValueOnce({ content: 'Asked about JS-1001 and a refund.' })
    const m = await appendTurns(s, [{ role: 'user', text: 'm4' }, { role: 'assistant', text: 'm5' }], 3, NOW)
    expect(h.aiChat).toHaveBeenCalledTimes(1)
    expect(h.aiChat.mock.calls[0][0]).toMatchObject({ feature: 'outreach_workflow', cacheNamespace: 'platform', modelHint: 'fast' })
    const prompt = h.aiChat.mock.calls[0][0].messages[1].content as string
    expect(prompt).toContain('Asked about JS-1001.')
    expect(prompt).toContain('m0')
    expect(prompt).toContain('m2')
    expect(prompt).not.toContain('m3')
    expect(m.summary).toBe('Asked about JS-1001 and a refund.')
    expect(m.turns.map(t => t.text)).toEqual(['m3', 'm4', 'm5'])
    expect(saves).toHaveLength(1)
  })

  it('falls back to a plain digest when the gateway fails, losing nothing silently', async () => {
    row = { summary: null, turns: [turn(0), turn(1)] }
    h.aiChat.mockRejectedValueOnce(new Error('down'))
    const m = await appendTurns(s, [{ role: 'user', text: 'm2' }], 1, NOW)
    expect(m.turns.map(t => t.text)).toEqual(['m2'])
    expect(m.summary).toContain('m0')
    expect(m.summary).toContain('m1')
  })
})

describe('memory.read and memory.write', () => {
  it('writes a turn, then reads it back with its summary text', async () => {
    const w: any = await MEMORY_EXECUTORS['memory.write'].execute(ctx({ text: 'Where is JS-1001?', role: 'user', key: 'support' }))
    expect(w).toMatchObject({ kind: 'next', port: 'out', output: { ok: true, turns: 1 } })
    expect(saves[0].slice(0, 3)).toEqual(['contact', 'c1', 'support'])
    const r: any = await MEMORY_EXECUTORS['memory.read'].execute(ctx({ key: 'support' }))
    expect(r).toMatchObject({ port: 'out', output: { ok: true, found: true, text: 'Customer: Where is JS-1001?' } })
  })

  it('reads nothing as found: false', async () => {
    expect(await MEMORY_EXECUTORS['memory.read'].execute(ctx({}))).toMatchObject({ port: 'out', output: { found: false, turns: [] } })
  })

  it('clears with the clear option', async () => {
    const r = await MEMORY_EXECUTORS['memory.write'].execute(ctx({ clear: true }))
    expect(r).toMatchObject({ port: 'out', output: { cleared: true } })
    expect(h.query.mock.calls.some(c => String(c[0]).includes('DELETE FROM workflow_memory'))).toBe(true)
  })

  it('takes the error exit with no subject, no text, or a database error', async () => {
    const none = { subject_type: 'none', subject_id: null }
    expect(await MEMORY_EXECUTORS['memory.read'].execute(ctx({}, none))).toMatchObject({ port: 'error', output: { error: 'no_subject' } })
    expect(await MEMORY_EXECUTORS['memory.write'].execute(ctx({ text: ' ' }))).toMatchObject({ port: 'error', output: { error: 'no_text' } })
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await MEMORY_EXECUTORS['memory.read'].execute(ctx({}))).toMatchObject({ port: 'error', output: { error: 'db down' } })
  })

  it('keeps a run with no contact in its own memory, by key', async () => {
    const none = { subject_type: 'none', subject_id: null }
    await MEMORY_EXECUTORS['memory.write'].execute(ctx({ text: 'hello', subjectKey: 'a@b.in' }, none))
    expect(saves[0].slice(0, 3)).toEqual(['none', 'a@b.in', ''])
  })
})
