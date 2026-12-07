import { describe, it, expect } from 'vitest'
import { dynamicFieldList, mergeRunState, planQueue, type ExistingRow, type JobState } from '@/lib/i18n/content/queue'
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
const plan = (values: Record<string, string>, existing: ExistingRow[], targets = ['hi'] as any) =>
  planQueue({ sources: [{ id: 'p1', values }], existing, fields: ['name'], targets })

describe('planQueue', () => {
  it('inserts a pending row per missing language', () => {
    expect(plan({ name: 'Hammer' }, [], ['hi', 'ta']).insert).toEqual([
      { entityId: 'p1', field: 'name', locale: 'hi' },
      { entityId: 'p1', field: 'name', locale: 'ta' },
    ])
  })

  it('leaves an up-to-date machine row alone', () => {
    expect(plan({ name: 'Hammer' }, [row({})])).toEqual({ insert: [], requeue: [], stale: [], restore: [], remove: [] })
  })

  it('re-queues a machine row whose source changed', () => {
    expect(plan({ name: 'Claw hammer' }, [row({})]).requeue).toEqual(['r1'])
  })

  it('does not re-queue a row already pending', () => {
    expect(plan({ name: 'Claw hammer' }, [row({ status: 'pending' })]).requeue).toEqual([])
  })

  it('does not retry a failed row until its source changes', () => {
    expect(plan({ name: 'Hammer' }, [row({ status: 'failed' })]).requeue).toEqual([])
    expect(plan({ name: 'Claw hammer' }, [row({ status: 'failed' })]).requeue).toEqual(['r1'])
  })

  it('never overwrites a human row: flags it stale instead', () => {
    const p = plan({ name: 'Claw hammer' }, [row({ origin: 'human' })])
    expect(p.stale).toEqual(['r1'])
    expect(p.requeue).toEqual([])
  })

  it('restores a stale human row when the source goes back', () => {
    expect(plan({ name: 'Hammer' }, [row({ origin: 'human', status: 'stale' })]).restore).toEqual(['r1'])
  })

  it('removes machine rows and flags human rows when the source is emptied', () => {
    expect(plan({ name: '' }, [row({})]).remove).toEqual(['r1'])
    expect(plan({ name: '' }, [row({ origin: 'human' })]).stale).toEqual(['r1'])
    expect(plan({ name: '' }, []).insert).toEqual([])
  })
})

describe('planQueue with per-row languages', () => {
  const tamil = (values: Record<string, string>, existing: ExistingRow[]) =>
    planQueue({ sources: [{ id: 'p1', values }], existing, fields: ['name'], targets: ['en', 'hi', 'ta'], sourceLocale: () => 'ta' })

  it('never translates a row into its own language', () => {
    expect(tamil({ name: 'Hammer' }, []).insert.map(r => r.locale)).toEqual(['en', 'hi'])
  })

  it('drops a machine row in the language the row is now written in, keeping a human one', () => {
    expect(tamil({ name: 'Hammer' }, [row({ id: 'm', locale: 'ta' })]).remove).toEqual(['m'])
    expect(tamil({ name: 'Hammer' }, [row({ id: 'h', locale: 'ta', origin: 'human' })]).remove).toEqual([])
  })
})

describe('dynamicFieldList', () => {
  it('joins the fields a record has now with those it had', () => {
    expect(dynamicFieldList([{ id: '1', values: { 'b.a.title': 'Hi', title: 'Home' } }, { id: '2', values: { 'b.c.body': 'Text' } }], [{ field: 'b.a.title' }, { field: 'b.gone.heading' }])).toEqual([
      'b.a.title',
      'title',
      'b.c.body',
      'b.gone.heading',
    ])
    expect(dynamicFieldList([], [])).toEqual([])
  })

  it('removes the machine rows of a field that is gone', () => {
    const out = planQueue({
      sources: [{ id: 'p1', values: { 'b.a.title': 'Hammer' } }],
      existing: [row({ field: 'b.a.title' }), row({ id: 'r2', field: 'b.gone.heading' })],
      fields: ['b.a.title', 'b.gone.heading'],
      targets: ['hi'] as any,
    })
    expect(out.remove).toEqual(['r2'])
    expect(out.insert).toEqual([])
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
