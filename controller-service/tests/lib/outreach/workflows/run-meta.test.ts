// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))

import { runMeta } from '@controller/lib/outreach/workflows/nodes/run-meta'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'

const exec = (values: unknown) => runMeta.execute({ run: { id: 'r1' }, config: { values } } as any)
const saved = () => JSON.parse(m.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE'))![1][1])

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [{ meta: null }] })
})

describe('run.meta', () => {
  it('is in the manifest and needs no contact', () => {
    expect(NODE_MANIFEST['run.meta']).toMatchObject({ ports: ['out'], needsContact: false })
  })

  it('saves string pairs, cutting long values', async () => {
    const r = await exec({ order: 'A-1', note: 'x'.repeat(300), n: 5 })
    expect(r).toEqual({ kind: 'next', port: 'out', output: { saved: 3, dropped: 0 } })
    expect(saved().order).toBe('A-1')
    expect(saved().note).toHaveLength(200)
    expect(saved().n).toBe('5')
  })

  it('merges into what the run already has instead of replacing it', async () => {
    m.query.mockResolvedValueOnce({ rows: [{ meta: { order: 'A-1', stage: 'new' } }] })
    await exec({ stage: 'paid', city: 'Pune' })
    expect(saved()).toEqual({ order: 'A-1', stage: 'paid', city: 'Pune' })
  })

  it('drops bad keys, objects and blanks', async () => {
    const r = await exec({ 'bad key!': 'x', ok_key: 'y', obj: { a: 1 }, nothing: null, __proto__x: 'z' })
    expect(r).toMatchObject({ output: { saved: 2, dropped: 3 } })
    expect(Object.keys(saved()).sort()).toEqual(['__proto__x', 'ok_key'].sort())
  })

  it('keeps at most 20 keys on the run, but still overwrites an existing key', async () => {
    const have = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, 'v']))
    m.query.mockResolvedValueOnce({ rows: [{ meta: have }] })
    const r = await exec({ k0: 'new', extra: 'no' })
    expect(r).toMatchObject({ output: { saved: 1, dropped: 1 } })
    expect(saved().k0).toBe('new')
    expect(saved().extra).toBeUndefined()
    expect(Object.keys(saved())).toHaveLength(20)
  })

  it('does not write when nothing is saved', async () => {
    await exec({})
    expect(m.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE'))).toBe(false)
  })
})
