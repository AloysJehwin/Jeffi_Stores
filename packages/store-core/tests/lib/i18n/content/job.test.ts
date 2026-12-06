import { describe, it, expect, vi, beforeEach } from 'vitest'

const q = {
  readJobState: vi.fn(),
  writeJobState: vi.fn(),
  sweepChanges: vi.fn(),
  backfillStep: vi.fn(),
  removeOrphans: vi.fn(),
  queueTranslations: vi.fn(),
}
const drainTranslationQueue = vi.fn()
vi.mock('@/lib/tenancy/tenant-context', () => ({
  resolveTenant: vi.fn(async () => ({ tenantId: 't1' })),
  runWithTenantContext: vi.fn((_c: unknown, fn: () => Promise<unknown>) => fn()),
}))
vi.mock('@/lib/i18n/content/queue', async () => ({
  mergeRunState: (await vi.importActual<any>('@/lib/i18n/content/queue')).mergeRunState,
  readJobState: () => q.readJobState(),
  writeJobState: (s: unknown) => q.writeJobState(s),
  sweepChanges: (s: unknown) => q.sweepChanges(s),
  backfillStep: (s: unknown) => q.backfillStep(s),
  removeOrphans: () => q.removeOrphans(),
  queueTranslations: (...a: unknown[]) => q.queueTranslations(...a),
}))
vi.mock('@/lib/i18n/content/worker', () => ({ drainTranslationQueue: (o: unknown) => drainTranslationQueue(o) }))
const catalog = { beforeSweep: vi.fn(async () => 0), afterDrain: vi.fn(async () => 0) }
vi.mock('@/lib/i18n/content/entities/catalog-jobs', () => ({ beforeSweep: () => catalog.beforeSweep(), afterDrain: () => catalog.afterDrain() }))

import { runContentTranslationJob, translateAfterSave } from '@/lib/i18n/content/job'

beforeEach(() => {
  vi.clearAllMocks()
  q.readJobState.mockResolvedValue({})
  q.sweepChanges.mockImplementation(async (s: any) => ({ state: { ...s, cursors: { product: 'c1' } }, queued: 2 }))
  q.backfillStep.mockImplementation(async (s: any) => ({ state: s, queued: 3 }))
  q.removeOrphans.mockResolvedValue(1)
  drainTranslationQueue.mockResolvedValue({ calls: 1, translated: 5, failed: 0, stoppedBy: 'empty' })
})

describe('runContentTranslationJob', () => {
  it('does nothing while paused', async () => {
    q.readJobState.mockResolvedValue({ paused: true })
    expect(await runContentTranslationJob()).toEqual({ paused: true, queued: 0, orphans: 0, drain: null })
    expect(drainTranslationQueue).not.toHaveBeenCalled()
  })

  it('sweeps, backfills, cleans up once a day, saves state and drains on the store wallet', async () => {
    const run = await runContentTranslationJob({ maxCalls: 4 })
    expect(run).toMatchObject({ paused: false, queued: 5, orphans: 1 })
    expect(q.writeJobState).toHaveBeenCalledWith(expect.objectContaining({ cursors: { product: 'c1' }, orphansAt: expect.any(String) }))
    expect(drainTranslationQueue).toHaveBeenCalledWith({ cacheNamespace: 't1', maxCalls: 4 })
  })

  it('harvests catalog terms before the sweep and syncs slugs after the drain', async () => {
    const order: string[] = []
    catalog.beforeSweep.mockImplementationOnce(async () => (order.push('terms'), 0))
    q.sweepChanges.mockImplementationOnce(async (s: any) => (order.push('sweep'), { state: s, queued: 0 }))
    drainTranslationQueue.mockImplementationOnce(async () => (order.push('drain'), { calls: 0, translated: 0, failed: 0, stoppedBy: 'empty' }))
    catalog.afterDrain.mockImplementationOnce(async () => (order.push('slugs'), 0))
    await runContentTranslationJob()
    expect(order).toEqual(['terms', 'sweep', 'drain', 'slugs'])
  })

  it('skips the clean-up within a day of the last one', async () => {
    q.readJobState.mockResolvedValue({ orphansAt: new Date().toISOString() })
    expect((await runContentTranslationJob()).orphans).toBe(0)
    expect(q.removeOrphans).not.toHaveBeenCalled()
  })
})

describe('translateAfterSave', () => {
  it('queues and drains just that record', async () => {
    q.queueTranslations.mockResolvedValue(2)
    await translateAfterSave('product', ['p1'])
    expect(q.queueTranslations).toHaveBeenCalledWith('product', ['p1'])
    await vi.waitFor(() => expect(drainTranslationQueue).toHaveBeenCalledWith({ cacheNamespace: 't1', entity: 'product', ids: ['p1'], maxCalls: 6 }))
  })

  it('does not drain when nothing was queued or the store paused translation', async () => {
    q.queueTranslations.mockResolvedValue(0)
    await translateAfterSave('product', ['p1'])
    q.queueTranslations.mockResolvedValue(1)
    q.readJobState.mockResolvedValue({ paused: true })
    await translateAfterSave('product', ['p1'])
    expect(drainTranslationQueue).not.toHaveBeenCalled()
  })

  it('never throws into the save', async () => {
    q.queueTranslations.mockRejectedValue(new Error('db down'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(translateAfterSave('category', ['c1'])).resolves.toBeUndefined()
  })
})
