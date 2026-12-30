import { describe, it, expect, vi, beforeEach } from 'vitest'

// The job runner against an in-memory controls_operation_log; the operations themselves are stand-ins.
type Log = {
  id: string
  operation: string
  target: string
  status: string
  options: any
  product_ids: string[]
  processed: number
  failed_count: number
  failures: any[]
  changed_count?: number
  changed_since?: any[]
  error: string | null
  snapshot: any
  value?: any
  total: number
  is_rollback: boolean
  rollback_of: string | null
  applied_by: string | null
  admin_id: string | null
  rolled_back_at: string | null
  rolled_back_by?: string | null
}
const h = vi.hoisted(() => ({ logs: new Map<string, any>(), tables: { categories: new Map<string, any>(), brands: new Map<string, any>() } as Record<string, Map<string, any>>, n: 0 }))

const merge = (snapshot: any, slice: any) => {
  const out = { ...(snapshot ?? {}) }
  for (const [k, v] of Object.entries(slice ?? {})) out[k] = [...(out[k] ?? []), ...(v as any[])]
  return out
}
const active = () => [...h.logs.values()].filter((r: Log) => r.status === 'queued' || r.status === 'running')
const busyError = () => Object.assign(new Error('duplicate key'), { code: '23505' })

async function exec(sql: string, p: any[] = []): Promise<{ rows: any[]; rowCount: number }> {
  const out = (rows: any[]) => ({ rows, rowCount: rows.length })
  const log = (): Log => h.logs.get(p[0])
  if (/^SELECT 1 FROM controls_operation_log/.test(sql)) return out(active().length ? [{ one: 1 }] : [])
  if (/^INSERT INTO controls_operation_log/.test(sql)) {
    if (active().length) throw busyError()
    const id = `job-${++h.n}`
    const rollback = /is_rollback, rollback_of/.test(sql)
    h.logs.set(id, {
      id, operation: p[0], target: p[1], status: 'queued', product_ids: p[2], processed: 0, failed_count: 0, failures: [], error: null, snapshot: {},
      ...(rollback
        ? { options: null, applied_by: p[3], admin_id: p[4], total: p[6], is_rollback: true, rollback_of: p[7] }
        : { value: JSON.parse(p[3]), options: JSON.parse(p[4]), applied_by: p[5], admin_id: p[6], total: p[7], is_rollback: false, rollback_of: null }),
      rolled_back_at: null,
    })
    return out([{ id }])
  }
  if (/^SELECT id, operation, target, status, snapshot/.test(sql)) return out(h.logs.has(p[0]) ? [log()] : [])
  if (/^UPDATE controls_operation_log SET status = 'running'/.test(sql)) {
    const r: Log | undefined = [...h.logs.values()].find((x: Log) => x.status === 'queued')
    if (!r) return out([])
    r.status = 'running'
    const { id, operation, target, options, product_ids, processed, is_rollback, rollback_of, applied_by, admin_id } = r
    return out([{ id, operation, target, options, product_ids, processed, is_rollback, rollback_of, applied_by, admin_id }])
  }
  if (/^SELECT processed, status FROM controls_operation_log/.test(sql)) return out([{ processed: log().processed, status: log().status }])
  if (/^UPDATE controls_operation_log SET processed = processed \+ \$2, snapshot/.test(sql)) {
    const r = log()
    r.processed += p[1]
    r.snapshot = merge(r.snapshot, JSON.parse(p[2]))
    r.value = JSON.parse(p[3])
    return out([])
  }
  if (/^UPDATE controls_operation_log SET processed = processed \+ \$2, changed_count/.test(sql)) {
    const r = log()
    r.processed += p[1]
    r.changed_count = (r.changed_count ?? 0) + p[2]
    r.changed_since = [...(r.changed_since ?? []), ...JSON.parse(p[3])].slice(0, 50)
    return out([])
  }
  if (/^SELECT e->'marks' AS marks FROM controls_operation_log/.test(sql)) {
    const own = (log().snapshot?.[p[1]] ?? []).find((e: any) => e.id === p[2] && 'marks' in e)
    return out(own ? [{ marks: own.marks }] : [])
  }
  if (/^SELECT operation, target, EXISTS/.test(sql)) {
    if (!h.logs.has(p[0])) return out([])
    const s = log().snapshot
    const units = Array.isArray(s) ? s : Object.values(s ?? {}).flatMap(v => (Array.isArray(v) ? v : []))
    return out([{ operation: log().operation, target: log().target, fresh: units.some((u: any) => u && ('after' in u || 'made' in u)) }])
  }
  if (/^UPDATE controls_operation_log SET processed = processed \+ \$2, heartbeat_at/.test(sql)) {
    log().processed += p[1]
    return out([])
  }
  if (/SET processed = processed \+ 1, failed_count/.test(sql)) {
    const r = log()
    if (r.status !== 'running' || r.processed !== p[4]) return { rows: [], rowCount: 0 }
    r.processed++
    r.failed_count++
    r.failures.push({ id: p[1], name: p[2], reason: p[3] })
    return { rows: [], rowCount: 1 }
  }
  if (/SET status = CASE/.test(sql)) {
    const r = log()
    if (r.status !== 'running') return out([])
    r.status = p[1] == null && r.failed_count === 0 ? 'done' : r.processed > r.failed_count ? 'partial' : 'failed'
    r.error = p[1]
    return out([{ status: r.status }])
  }
  if (/SET rolled_back_at = NOW\(\)/.test(sql)) {
    Object.assign(log(), { rolled_back_at: 'now', rolled_back_by: p[1] })
    return out([])
  }
  if (/^UPDATE controls_operation_log SET status = 'queued'/.test(sql)) {
    const r = log()
    if (r.status === 'running' && r.processed === p[1]) r.status = 'queued'
    return out([])
  }
  if (/^SELECT operation, snapshot FROM controls_operation_log/.test(sql)) return out(h.logs.has(p[0]) ? [{ operation: log().operation, snapshot: log().snapshot }] : [])
  if (/^SELECT name FROM/.test(sql)) return out([{ name: `Name ${p[0]}` }])
  const table = /^SELECT \* FROM (categories|brands)/.exec(sql)?.[1]
  if (table) return out((p[0] as string[]).flatMap(id => (h.tables[table].has(id) ? [{ ...h.tables[table].get(id) }] : [])))
  throw new Error(`unexpected SQL: ${sql}`)
}

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn((sql: string, p?: any[]) => exec(sql, p)),
  queryOne: vi.fn(async (sql: string, p?: any[]) => (await exec(sql, p)).rows[0] ?? null),
  withTransaction: vi.fn(async (fn: any) => fn({ query: (sql: string, p?: any[]) => exec(sql, p) })),
}))
vi.mock('@/lib/admin/entity-revisions', () => ({ recordDirectRevision: vi.fn() }))
vi.mock('@/lib/catalog/category-draft', () => ({ categoryContentOf: (r: any) => ({ name: r.name, is_active: r.is_active }) }))
vi.mock('@/lib/catalog/brand-draft', () => ({ brandContentOf: (r: any) => ({ name: r.name, is_active: r.is_active }) }))
vi.mock('@/lib/orders/placement', () => ({ stockFollowsInventory: vi.fn(async () => false) }))
vi.mock('@admin/app/api/(admin)/admin/controls/product-ops', () => ({
  applyProductOp: vi.fn(),
  restoreProductUnit: vi.fn(async () => 'restored'),
  isProductOp: (op: string) => op !== 'nope',
  unitLabel: vi.fn(async (_db: any, u: any) => ({ id: u.row.id ?? null, name: u.row.name ?? null })),
  productChangedCount: vi.fn(async () => 0),
}))
vi.mock('@admin/app/api/(admin)/admin/controls/taxonomy-ops', () => ({
  applyTaxonomyOp: vi.fn(),
  switchOwn: vi.fn(),
  switchSlice: vi.fn(),
  restoreTaxonomyUnit: vi.fn(async () => 'restored'),
  taxonomyChangedCount: vi.fn(async () => 0),
}))
vi.mock('@admin/app/api/(admin)/admin/controls/image-op', () => ({ applyImageOp: vi.fn(), forgetStaged: vi.fn() }))

import core from '../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { ControlsBusyError, JobStartError, jobBusy, rollbackCheck, runTick, snapshotUnits, startJob, startRollback } from '@admin/app/api/(admin)/admin/controls/jobs'
import { OpValueError } from '@admin/app/api/(admin)/admin/controls/bulk-ops'
import { applyProductOp, productChangedCount, restoreProductUnit } from '@admin/app/api/(admin)/admin/controls/product-ops'
import { restoreTaxonomyUnit, switchOwn, switchSlice, taxonomyChangedCount } from '@admin/app/api/(admin)/admin/controls/taxonomy-ops'
import { applyImageOp, forgetStaged } from '@admin/app/api/(admin)/admin/controls/image-op'
import { recordDirectRevision } from '@/lib/admin/entity-revisions'
import { stockFollowsInventory } from '@/lib/orders/placement'

const msg = core.api.controls
const ACTOR = { email: 'owner@shop.test', adminId: 'a1' }
const ids = (n: number, p = 'p') => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)
const row = (id: string): Log => h.logs.get(id)
const productSnap = (list: string[]) => ({ products: list.map(id => ({ id, name: id, before: { is_featured: false } })) })

async function start(over: Partial<Parameters<typeof startJob>[0]> = {}) {
  return startJob({ operation: 'set_featured', target: 'products', value: 'true', options: { input: 'true', inherit_to_variants: true }, ids: ids(3), actor: ACTOR, ...over })
}
/** A finished job with its snapshot, as a rollback finds it. */
function finished(over: Partial<Log> = {}): string {
  const id = `done-${++h.n}`
  h.logs.set(id, {
    id, operation: 'set_featured', target: 'products', status: 'done', options: {}, product_ids: ['p1', 'p2'], processed: 2, failed_count: 0, failures: [], error: null,
    snapshot: productSnap(['p1', 'p2']), total: 2, is_rollback: false, rollback_of: null, applied_by: 'owner@shop.test', admin_id: 'a1', rolled_back_at: null, ...over,
  })
  return id
}
const refusal = async (p: Promise<unknown>) => p.then(() => null, e => e)

beforeEach(() => {
  vi.clearAllMocks()
  h.logs.clear()
  h.tables.categories.clear()
  h.tables.brands.clear()
  vi.mocked(applyProductOp).mockImplementation(async (_db, _op, value, list) => ({ updated: list.length, snapshot: productSnap(list), logValue: value }))
  vi.mocked(stockFollowsInventory).mockResolvedValue(false)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('starting a job', () => {
  it('queues the run with what History shows and what the runner needs', async () => {
    const id = await start()
    expect(row(id)).toMatchObject({
      status: 'queued', operation: 'set_featured', target: 'products', product_ids: ['p1', 'p2', 'p3'], total: 3, value: 'true',
      options: { input: 'true', inherit_to_variants: true }, applied_by: 'owner@shop.test', admin_id: 'a1', processed: 0,
    })
    expect(await jobBusy()).toBe(true)
  })

  it('lets the database refuse a second job while one waits or runs', async () => {
    await start()
    expect(await refusal(start())).toBeInstanceOf(ControlsBusyError)
    expect(h.logs.size).toBe(1)
  })

  it('is free again once the job has ended', async () => {
    expect(await jobBusy()).toBe(false)
    const id = await start()
    await runTick(60_000)
    expect(row(id).status).toBe('done')
    expect(await jobBusy()).toBe(false)
  })
})

describe('snapshotUnits', () => {
  it('reads old bare arrays and the snapshot by kind, newest first', () => {
    expect(snapshotUnits([{ id: 'p1' }, { id: 'p2' }])).toEqual([{ kind: 'products', row: { id: 'p2' } }, { kind: 'products', row: { id: 'p1' } }])
    const units = snapshotUnits({ subs: [{ id: 's1' }], products: [{ id: 'p1' }], categories: [{ id: 'c1' }], junk: [{ id: 'x' }] })
    expect(units.map(u => `${u.kind}:${u.row.id}`)).toEqual(['categories:c1', 'subs:s1', 'products:p1'])
    expect(snapshotUnits(null)).toEqual([])
    expect(snapshotUnits('x')).toEqual([])
  })
})

describe('running a job', () => {
  it('answers idle when nothing waits', async () => {
    expect(await runTick(60_000)).toEqual({ job: null })
  })

  it('works the products a slice at a time and keeps every slice’s snapshot', async () => {
    const id = await start({ ids: ids(150) })
    expect(await runTick(60_000)).toEqual({ job: id, state: 'finished' })
    expect(vi.mocked(applyProductOp).mock.calls.map(c => c[3].length)).toEqual([100, 50])
    expect(applyProductOp).toHaveBeenCalledWith(expect.anything(), 'set_featured', 'true', expect.any(Array), { inheritToVariants: true })
    expect(row(id)).toMatchObject({ status: 'done', processed: 150, failed_count: 0, error: null, value: 'true' })
    expect(row(id).snapshot.products).toHaveLength(150)
  })

  it('tries a failed slice one product at a time and ends partly done, with the reason', async () => {
    vi.mocked(applyProductOp).mockImplementation(async (_db, _op, value, list) => {
      if (list.includes('p2')) throw new Error('price below cost')
      return { updated: list.length, snapshot: productSnap(list), logValue: value }
    })
    const id = await start()
    await runTick(60_000)
    expect(row(id)).toMatchObject({ status: 'partial', processed: 3, failed_count: 1 })
    expect(row(id).failures).toEqual([{ id: 'p2', name: 'Name p2', reason: 'price below cost' }])
    expect(row(id).snapshot.products.map((p: any) => p.id)).toEqual(['p1', 'p3'])
  })

  it('ends failed when nothing could be changed', async () => {
    vi.mocked(applyProductOp).mockRejectedValue(new Error('locked'))
    const id = await start({ ids: ['p1'] })
    await runTick(60_000)
    expect(row(id)).toMatchObject({ status: 'failed', processed: 1, failed_count: 1 })
  })

  it('stops the whole job on a value the operation cannot take', async () => {
    vi.mocked(applyProductOp).mockRejectedValue(new OpValueError('percentage must be > 0'))
    const id = await start()
    await runTick(60_000)
    expect(row(id)).toMatchObject({ status: 'failed', processed: 0, error: 'percentage must be > 0' })
    expect(applyProductOp).toHaveBeenCalledTimes(1)
  })

  it('stops, writing nothing, when another runner took the job over', async () => {
    const id = await start()
    vi.mocked(applyProductOp).mockImplementationOnce(async () => {
      row(id).processed = 2
      throw new Error('timeout')
    })
    expect(await runTick(60_000)).toEqual({ job: id, state: 'lost' })
    expect(applyProductOp).toHaveBeenCalledTimes(1)
    expect(row(id).status).toBe('running')
  })

  it('waits for the next tick when its time is up, and goes on from there', async () => {
    const id = await start({ ids: ids(150) })
    expect(await runTick(-1)).toEqual({ job: id, state: 'paused' })
    expect(row(id)).toMatchObject({ status: 'queued', processed: 0 })
    expect(await runTick(60_000)).toEqual({ job: id, state: 'finished' })
    expect(row(id)).toMatchObject({ status: 'done', processed: 150 })
  })

  it('replaces images one product at a time and forgets the staged upload at the end', async () => {
    vi.mocked(applyImageOp).mockImplementation(async (_db, _o, list) => ({ updated: list.length, snapshot: { productImages: list.map(product_id => ({ product_id, rows: [] })) }, logValue: { slot: 1 } }))
    const options = { slot: 1, alt: null, upload: { key: 'imports/hero.jpg', name: 'hero.jpg', type: 'image/jpeg' } }
    const id = await start({ operation: 'set_images', value: { slot: 1 }, options })
    await runTick(60_000)
    expect(vi.mocked(applyImageOp).mock.calls.map(c => c[2])).toEqual([['p1'], ['p2'], ['p3']])
    expect(applyImageOp).toHaveBeenCalledWith(expect.anything(), options, ['p1'])
    expect(forgetStaged).toHaveBeenCalledWith('imports/hero.jpg')
    expect(row(id).status).toBe('done')
  })

  it('switches a category first, then its products a hundred at a time, each slice kept before the next', async () => {
    h.tables.categories.set('c1', { id: 'c1', name: 'Tools', is_active: true })
    vi.mocked(switchOwn).mockImplementation(async (_db, _t, c) => {
      h.tables.categories.get(c).is_active = false
      return { updated: 1, snapshot: { categories: [{ id: c, name: 'Tools', before: { is_active: true }, marks: [c] }] }, logValue: 'false' }
    })
    const kept: number[] = []
    const slice = (n: number, done: number) => async () => {
      kept.push(row(id).snapshot.products?.length ?? 0)
      return { updated: n, snapshot: { products: ids(n).map(p => ({ id: p, name: p, before: { is_active: true } })) }, logValue: 'false', done }
    }
    vi.mocked(switchSlice).mockImplementationOnce(slice(100, 0)).mockImplementationOnce(slice(100, 0)).mockImplementationOnce(slice(20, 1))
    const id = await start({ operation: 'set_active', target: 'categories', value: 'false', options: { input: 'false' }, ids: ['c1'] })
    await runTick(60_000)
    expect(switchOwn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(switchSlice).mock.calls.map(c => c.slice(1))).toEqual(Array(3).fill(['categories', 'c1', 'false', ['c1'], 100]))
    expect(kept).toEqual([0, 100, 200])
    expect(row(id)).toMatchObject({ status: 'done', processed: 1 })
    expect(recordDirectRevision).toHaveBeenCalledTimes(1)
    expect(recordDirectRevision).toHaveBeenCalledWith({ type: 'category', id: 'c1', before: { name: 'Tools', is_active: true }, after: { name: 'Tools', is_active: false }, actorAdminId: 'a1' })
  })

  it('goes on with the products after a restart, with the marks the first step kept', async () => {
    const id = await start({ operation: 'set_active', target: 'brands', value: 'true', options: { input: 'true' }, ids: ['b1'] })
    row(id).snapshot = { brands: [{ id: 'b1', name: 'Bosch', before: { is_active: false }, marks: ['b1'] }] }
    vi.mocked(switchSlice).mockResolvedValueOnce({ updated: 3, snapshot: { products: [] }, logValue: 'true', done: 1 })
    await runTick(60_000)
    expect(switchOwn).not.toHaveBeenCalled()
    expect(switchSlice).toHaveBeenCalledWith(expect.anything(), 'brands', 'b1', 'true', ['b1'], 100)
    expect(row(id).status).toBe('done')
  })
})

describe('starting a rollback', () => {
  it('refuses what cannot be rolled back, with the reason', async () => {
    const cases: [string, string, number][] = [
      ['missing', msg.logNotFound, 404],
      [finished({ is_rollback: true }), msg.cannotRollbackRollback, 409],
      [finished({ rolled_back_at: '2026-12-01' }), msg.alreadyRolledBack, 409],
      [finished({ status: 'running' }), msg.jobs.notFinished, 409],
      [finished({ snapshot: {} }), msg.noSnapshot, 409],
      [finished({ operation: 'nope' }), msg.rollbackUnsupported.replace('{operation}', 'nope'), 409],
    ]
    for (const [id, text, status] of cases) {
      const e = await refusal(startRollback(id, ACTOR))
      expect(e).toBeInstanceOf(JobStartError)
      expect([e.message, e.status]).toEqual([text, status])
    }
  })

  it('refuses to turn stock sync off again while stock follows inventory', async () => {
    vi.mocked(stockFollowsInventory).mockResolvedValue(true)
    const id = finished({ operation: 'set_stock_sync', snapshot: { products: [{ id: 'p1', before: { inventory_sync: false } }] } })
    expect((await refusal(startRollback(id, ACTOR))).message).toBe(msg.bulk.syncRequired)
  })

  it('queues the rollback as a job of its own, one unit per snapshot row', async () => {
    const original = finished()
    const r = await startRollback(original, ACTOR)
    expect(r.total).toBe(2)
    expect(row(r.id)).toMatchObject({ status: 'queued', is_rollback: true, rollback_of: original, total: 2, applied_by: 'owner@shop.test', operation: 'set_featured' })
  })

  it('waits its turn like any job', async () => {
    const original = finished()
    await start()
    expect(await refusal(startRollback(original, ACTOR))).toBeInstanceOf(ControlsBusyError)
  })
})

describe('running a rollback', () => {
  it('writes the snapshot back newest first and closes the original entry', async () => {
    const original = finished({ snapshot: { products: [{ id: 'p1', before: { a: 1 } }, { id: 'p2', before: { a: 2 } }], variants: [{ id: 'v1', before: { a: 3 } }] } })
    const { id } = await startRollback(original, ACTOR)
    await runTick(60_000)
    expect(vi.mocked(restoreProductUnit).mock.calls.map(c => `${c[2].kind}:${c[2].row.id}`)).toEqual(['variants:v1', 'products:p2', 'products:p1'])
    expect(restoreProductUnit).toHaveBeenCalledWith(expect.anything(), 'set_featured', expect.anything())
    expect(row(id)).toMatchObject({ status: 'done', processed: 3 })
    expect(row(original)).toMatchObject({ rolled_back_at: 'now', rolled_back_by: 'owner@shop.test' })
  })

  it('leaves the original open after a partial rollback, so it can be rolled back again', async () => {
    vi.mocked(restoreProductUnit).mockImplementation(async (_db, _op, u: any) => {
      if (u.row.id === 'p2') throw new Error('row gone')
      return 'restored'
    })
    const original = finished()
    const { id } = await startRollback(original, ACTOR)
    await runTick(60_000)
    expect(row(id)).toMatchObject({ status: 'partial', failed_count: 1 })
    expect(row(id).failures).toEqual([{ id: 'p2', name: 'p2', reason: 'row gone' }])
    expect(row(original).rolled_back_at).toBeNull()
  })

  it('leaves what was changed since as it is, names it, and still closes the original entry', async () => {
    vi.mocked(restoreProductUnit).mockImplementation(async (_db, _op, u: any) => (u.row.id === 'p2' ? 'changed' : 'restored'))
    const original = finished()
    const { id } = await startRollback(original, ACTOR)
    await runTick(60_000)
    expect(row(id)).toMatchObject({ status: 'done', processed: 2, failed_count: 0, changed_count: 1, changed_since: [{ id: 'p2', name: 'p2' }] })
    expect(row(original).rolled_back_at).toBe('now')
  })

  it('restores categories through their own rows and records the revisions', async () => {
    h.tables.categories.set('c1', { id: 'c1', name: 'Tools', is_active: false })
    vi.mocked(restoreTaxonomyUnit).mockImplementation(async (_db, u: any) => {
      Object.assign(h.tables[u.kind]?.get(u.row.id) ?? {}, u.row.before)
      return 'restored'
    })
    const original = finished({ target: 'categories', operation: 'set_active', snapshot: { categories: [{ id: 'c1', name: 'Tools', before: { is_active: true } }], products: [{ id: 'p1', before: { is_active: true } }] } })
    const { id } = await startRollback(original, ACTOR)
    await runTick(60_000)
    expect(restoreTaxonomyUnit).toHaveBeenCalledTimes(2)
    expect(restoreProductUnit).not.toHaveBeenCalled()
    expect(recordDirectRevision).toHaveBeenCalledWith({ type: 'category', id: 'c1', before: { name: 'Tools', is_active: false }, after: { name: 'Tools', is_active: true }, actorAdminId: 'a1' })
    expect(row(id).status).toBe('done')
  })
})

describe('checking a rollback before it starts', () => {
  it('says that an entry from before the check overwrites later changes', async () => {
    expect(await rollbackCheck(finished())).toEqual({ changed: 0, legacy: true })
    expect(productChangedCount).not.toHaveBeenCalled()
  })

  it('counts what was changed since, by target', async () => {
    vi.mocked(productChangedCount).mockResolvedValue(2)
    vi.mocked(taxonomyChangedCount).mockResolvedValue(5)
    const snap = { products: [{ id: 'p1', name: 'p1', before: { is_featured: false }, after: { is_featured: true } }] }
    const products = finished({ snapshot: snap })
    expect(await rollbackCheck(products)).toEqual({ changed: 2, legacy: false })
    expect(productChangedCount).toHaveBeenCalledWith(expect.anything(), products, 'set_featured')
    expect(await rollbackCheck(finished({ target: 'categories', operation: 'set_active', snapshot: snap }))).toEqual({ changed: 5, legacy: false })
  })

  it('knows no entry it cannot find', async () => {
    expect(await rollbackCheck('missing')).toBeNull()
  })
})
