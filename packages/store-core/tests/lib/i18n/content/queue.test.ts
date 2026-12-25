import { describe, it, expect, vi } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/i18n/content/memory', () => ({ reuseTranslations: vi.fn(async () => 0) }))
vi.mock('@/lib/i18n/content/source', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/i18n/content/source')>()),
  getContentLocales: async () => ({ source: 'en', targets: ['hi', 'es'] }),
  loadSources: async () => [{ id: 'p1', values: { name: 'Black Decker Power Tools' } }],
}))

import { mergeRunState, planRequest, planStale, requestTranslations, type ExistingRow, type JobState } from '@/lib/i18n/content/queue'
import { sourceHash } from '@/lib/i18n/content/source'

const HAMMER = sourceHash('Hammer')
const row = (over: Partial<ExistingRow>): ExistingRow => ({
  id: 'r1',
  entity_id: 'p1',
  field: 'name',
  locale: 'hi',
  origin: 'machine',
  status: 'ready',
  source_hash: HAMMER,
  ...over,
})
const stale = (values: Record<string, string>, existing: ExistingRow[]) => planStale({ sources: [{ id: 'p1', values }], existing })

describe('planStale', () => {
  it('leaves an up-to-date row alone', () => {
    expect(stale({ name: 'Hammer' }, [row({})])).toEqual({ stale: [], restore: [], remove: [] })
  })

  it('marks machine and human rows out of date when the source changed, and queues nothing', () => {
    expect(stale({ name: 'Claw hammer' }, [row({}), row({ id: 'h', locale: 'ta', origin: 'human' })]).stale).toEqual(['r1', 'h'])
  })

  it('leaves a waiting row alone and drops a failed one whose source changed', () => {
    expect(stale({ name: 'Claw hammer' }, [row({ status: 'pending' })])).toEqual({ stale: [], restore: [], remove: [] })
    expect(stale({ name: 'Hammer' }, [row({ status: 'failed' })])).toEqual({ stale: [], restore: [], remove: [] })
    expect(stale({ name: 'Claw hammer' }, [row({ status: 'failed' })]).remove).toEqual(['r1'])
  })

  it('restores a row when the source goes back', () => {
    expect(stale({ name: 'Hammer' }, [row({ status: 'stale' })]).restore).toEqual(['r1'])
  })

  it('removes machine rows and flags human rows when the source is emptied', () => {
    expect(stale({ name: '' }, [row({})]).remove).toEqual(['r1'])
    expect(stale({ name: '' }, [row({ origin: 'human' })]).stale).toEqual(['r1'])
  })

  it('drops a machine row in the language the record is now written in, keeping a human one', () => {
    const plan = (r: ExistingRow) => planStale({ sources: [{ id: 'p1', values: { name: 'Hammer' } }], existing: [r], sourceLocale: () => 'ta' })
    expect(plan(row({ id: 'm', locale: 'ta' })).remove).toEqual(['m'])
    expect(plan(row({ id: 'h', locale: 'ta', origin: 'human' })).remove).toEqual([])
  })
})

describe('planRequest', () => {
  const ask = (existing: ExistingRow[], over: Partial<Parameters<typeof planRequest>[0]> = {}) =>
    planRequest({ sources: [{ id: 'p1', values: { name: 'Hammer' } }], existing, fields: () => ['name'], targets: ['hi'], engine: 'free', ...over })

  it('takes every missing language', () => {
    expect(ask([], { targets: ['hi', 'ta'] })).toEqual([
      { entityId: 'p1', field: 'name', locale: 'hi' },
      { entityId: 'p1', field: 'name', locale: 'ta' },
    ])
  })

  it('takes out-of-date and failed rows, not done ones', () => {
    expect(ask([row({ text: 'हथौड़ा' })])).toEqual([])
    expect(ask([row({ status: 'stale', text: 'हथौड़ा' })])).toHaveLength(1)
    expect(ask([row({ status: 'failed' })])).toHaveLength(1)
  })

  it('lets AI redo what the free engine wrote, not the other way round', () => {
    expect(ask([row({ engine: 'free', text: 'हथौड़ा' })], { engine: 'ai' })).toHaveLength(1)
    expect(ask([row({ engine: 'ai', text: 'हथौड़ा' })])).toEqual([])
  })

  it('redoes a machine text written in another script', () => {
    expect(ask([row({ locale: 'ta', text: 'हथौड़ा' })], { targets: ['ta'] })).toHaveLength(1)
  })

  it("leaves the owner's words unless forced", () => {
    const human = row({ origin: 'human', status: 'stale', text: 'हथौड़ा' })
    expect(ask([human])).toEqual([])
    expect(ask([human], { force: true })).toHaveLength(1)
  })

  it('never translates a record into its own language, nor empty text', () => {
    expect(ask([], { targets: ['en', 'ta'], sourceLocale: () => 'ta' }).map(r => r.locale)).toEqual(['en'])
    expect(ask([], { sources: [{ id: 'p1', values: { name: '' } }] })).toEqual([])
  })
})

describe('requestTranslations', () => {
  it("does not ask again for a text that is the store's brand name", async () => {
    const name = 'Black Decker Power Tools'
    const done = (['hi', 'es'] as const).map(locale => row({ locale, text: name, source_hash: sourceHash(name) }))
    const ask = async (brands: string[]) => {
      db.queryMany.mockImplementation(async (sql: string) => (sql.includes('FROM brands') ? brands.map(b => ({ name: b })) : done))
      db.query.mockImplementation(async (_sql: string, p: unknown[]) => ({ rowCount: (p[1] as string[]).length }))
      return requestTranslations('product', ['p1'], { engine: 'free', fields: ['name'] })
    }
    expect(await ask([name])).toBe(0)
    expect(await ask([])).toBe(2)
  })
})

describe('mergeRunState', () => {
  const backfill = { status: 'running' as const, startedAt: 't1', by: null, estimateInr: 5, after: {}, done: {} }

  it('keeps a pause set while the run was going', () => {
    const merged = mergeRunState({ paused: true }, { cursors: { product: 'c' } })
    expect(merged).toMatchObject({ paused: true, cursors: { product: 'c' } })
  })

  it('applies the run progress to the same backfill', () => {
    const fresh: JobState = { backfill }
    const run: JobState = { backfill: { ...backfill, after: { product: 'p9' }, done: { product: true }, status: 'done' } }
    expect(mergeRunState(fresh, run).backfill).toMatchObject({ after: { product: 'p9' }, done: { product: true }, status: 'done' })
  })

  it('keeps a backfill restarted meanwhile', () => {
    const fresh: JobState = { backfill: { ...backfill, startedAt: 't2' } }
    const run: JobState = { backfill: { ...backfill, done: { product: true } } }
    expect(mergeRunState(fresh, run).backfill).toEqual(fresh.backfill)
  })
})
