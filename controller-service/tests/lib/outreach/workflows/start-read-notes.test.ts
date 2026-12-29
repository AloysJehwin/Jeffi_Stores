// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
const h = vi.hoisted(() => ({ read: vi.fn(), log: vi.fn() }))
vi.mock('@controller/lib/outreach/notes-read', () => ({ readNotes: (...a: unknown[]) => h.read(...a) }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ currentRunLog: () => ({ add: h.log }) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
import { TRIGGER_NODES } from '@controller/lib/outreach/workflows/nodes/triggers'
import { fillInput } from '@controller/lib/outreach/workflows/engine/fill-input'

const INPUTS = [{ name: 'phone', type: 'phone' }, { name: 'city', type: 'text' }, { name: 'hours', type: 'text' }, { name: 'notes', type: 'long_text' }]
const ctx = (data: Record<string, unknown>, readNotes: unknown = true) =>
  ({ config: { readNotes }, node: { id: 'start', config: { inputs: INPUTS, readNotes } }, run: { id: 'r1', context: { vars: {}, nodes: {}, trigger: { data } } }, now: new Date() }) as any
const start = TRIGGER_NODES['trigger.manual']

beforeEach(() => vi.clearAllMocks())

describe('Start step: read the notes into empty inputs', () => {
  it('fills the empty inputs the workflow has, hands them on and logs what it read', async () => {
    h.read.mockResolvedValue({ found: { hours: '9 to 9' }, dropped: [{ name: 'city', value: 'Elsewhere' }] })
    const r = await start.execute(ctx({ phone: '+919000000001', city: '', notes: 'open 9 to 9' }))
    expect(h.read).toHaveBeenCalledWith('open 9 to 9', expect.objectContaining({ phone: '+919000000001' }), ['city', 'hours'])
    expect(r).toMatchObject({ kind: 'next', port: 'out', input: { hours: '9 to 9' }, output: { hours: '9 to 9', notesRead: { found: { hours: '9 to 9' }, dropped: [{ name: 'city', value: 'Elsewhere' }] } } })
    expect(h.log).toHaveBeenCalledWith(expect.objectContaining({ level: 'info', message: 'Read from the notes: hours' }))
  })

  it('says so and goes on when the notes could not be read', async () => {
    h.read.mockResolvedValue({ found: {}, dropped: [], error: 'notes_unread' })
    const r = await start.execute(ctx({ notes: 'x' }))
    expect(r).toMatchObject({ kind: 'next', port: 'out', output: { notesRead: { error: 'notes_unread' } } })
    expect(h.log).toHaveBeenCalledWith(expect.objectContaining({ level: 'warn' }))
  })

  it('off, or no notes: the data passes unchanged and nothing is read', async () => {
    expect(await start.execute(ctx({ notes: 'x', city: 'A' }, false))).toEqual({ kind: 'next', port: 'out', output: { notes: 'x', city: 'A' } })
    expect(await start.execute(ctx({ notes: '  ' }))).toEqual({ kind: 'next', port: 'out', output: { notes: '  ' } })
    expect(h.read).not.toHaveBeenCalled()
  })
})

describe('fillInput', () => {
  it('fills only what is empty and says what it filled', () => {
    const run = { context: { trigger: { type: 'manual', data: { city: 'Typed', hours: '', phone: '+91' } } } } as any
    expect(fillInput(run, { city: 'Read', hours: '9 to 9', owner_name: 'M', empty: '' })).toEqual(['hours', 'owner_name'])
    expect(run.context.trigger).toEqual({ type: 'manual', data: { city: 'Typed', hours: '9 to 9', phone: '+91', owner_name: 'M' } })
    const same = run.context.trigger
    expect(fillInput(run, { city: 'Again' })).toEqual([])
    expect(run.context.trigger).toBe(same)
  })
})
