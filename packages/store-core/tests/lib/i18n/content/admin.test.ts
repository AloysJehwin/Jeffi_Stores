import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
const queryMany = vi.fn()
const queryOne = vi.fn()
const getContentLocales = vi.fn()
const loadSources = vi.fn()
const queueTranslations = vi.fn()
const readJobState = vi.fn()
const writeJobState = vi.fn()
vi.mock('@/lib/shared/db', () => ({
  query: (...a: unknown[]) => query(...a),
  queryMany: (...a: unknown[]) => queryMany(...a),
  queryOne: (...a: unknown[]) => queryOne(...a),
}))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => null), runWithTenantContext: vi.fn((_c, fn) => fn()) }))
vi.mock('@/lib/i18n/content/source', async () => ({
  ...(await vi.importActual<any>('@/lib/i18n/content/source')),
  getContentLocales: () => getContentLocales(),
  loadSources: (...a: unknown[]) => loadSources(...a),
}))
vi.mock('@/lib/i18n/content/queue', () => ({
  queueTranslations: (...a: unknown[]) => queueTranslations(...a),
  readJobState: () => readJobState(),
  writeJobState: (...a: unknown[]) => writeJobState(...a),
}))
vi.mock('@/lib/i18n/content/worker', () => ({ drainTranslationQueue: vi.fn(async () => ({})) }))
vi.mock('@/lib/i18n/content/entities/catalog-terms', () => ({ harvestCatalogTerms: vi.fn(async () => 0) }))

import {
  TranslationInputError,
  estimateUnits,
  retranslate,
  saveHumanTranslation,
  setTranslationPaused,
  startBackfill,
} from '@/lib/i18n/content/admin'
import { sourceHash } from '@/lib/i18n/content/source'

const ADMIN = '11111111-2222-3333-4444-555555555555'

beforeEach(() => {
  vi.clearAllMocks()
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi', 'ta'] })
  loadSources.mockResolvedValue([{ id: 'p1', values: { name: 'Hammer' } }])
  query.mockResolvedValue({ rowCount: 2 })
  queueTranslations.mockResolvedValue(1)
  readJobState.mockResolvedValue({ cursors: { product: 'c' } })
})

describe('estimateUnits', () => {
  it('prices input and output tokens per thousand', () => {
    expect(estimateUnits(4000, 10)).toEqual([
      { type: 'token_1k_in', qty: 1.4 },
      { type: 'token_1k_out', qty: 3 },
    ])
  })
})

describe('saveHumanTranslation', () => {
  it('stores the owner text as a human row with the current source hash', async () => {
    await saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: ' हथौड़ा ', adminId: ADMIN })
    const [sql, params] = query.mock.calls[0]
    expect(sql).toContain("'human', 'ready'")
    expect(params).toEqual(['product', 'p1', 'name', 'hi', 'हथौड़ा', sourceHash('Hammer'), ADMIN])
  })

  it('drops an admin id that is not a uuid', async () => {
    await saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'x', adminId: 'api-key-7' })
    expect(query.mock.calls[0][1][6]).toBeNull()
  })

  it('hands an emptied field back to the machine', async () => {
    await saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: '   ', adminId: ADMIN })
    expect(query.mock.calls[0][0]).toContain("origin = 'machine', status = 'pending'")
    expect(queueTranslations).toHaveBeenCalledWith('product', ['p1'])
  })

  it('rejects unknown fields and languages the store does not offer', async () => {
    await expect(saveHumanTranslation({ entity: 'product', id: 'p1', field: 'sku', locale: 'hi', text: 'x', adminId: null })).rejects.toThrow(TranslationInputError)
    await expect(saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'gu', text: 'x', adminId: null })).rejects.toThrow(TranslationInputError)
    await expect(saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'en', text: 'x', adminId: null })).rejects.toThrow(TranslationInputError)
  })

  it('fails when the record is gone', async () => {
    loadSources.mockResolvedValue([])
    await expect(saveHumanTranslation({ entity: 'product', id: 'p9', field: 'name', locale: 'hi', text: 'x', adminId: null })).rejects.toThrow('Not found')
  })
})

describe('retranslate', () => {
  it('re-queues the chosen rows and counts new ones', async () => {
    expect(await retranslate({ entity: 'product', id: 'p1', field: 'name', locale: 'hi' })).toBe(3)
    const [sql, params] = query.mock.calls[0]
    expect(sql).toContain('AND field = $3')
    expect(sql).toContain('AND locale = $4')
    expect(params).toEqual(['product', 'p1', 'name', 'hi'])
  })

  it('re-queues the whole record without filters', async () => {
    await retranslate({ entity: 'category', id: 'c1' })
    expect(query.mock.calls[0][1]).toEqual(['category', 'c1'])
  })
})

describe('job state controls', () => {
  it('starts a backfill and clears a pause', async () => {
    readJobState.mockResolvedValue({ paused: true, cursors: { product: 'c' } })
    const b = await startBackfill({ adminId: ADMIN, estimateInr: 12.5 })
    expect(b).toMatchObject({ status: 'running', estimateInr: 12.5, after: {}, done: {} })
    expect(writeJobState).toHaveBeenCalledWith(expect.objectContaining({ paused: false, cursors: { product: 'c' }, backfill: b }))
  })

  it('refuses a backfill for a one-language store', async () => {
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    await expect(startBackfill({ adminId: null, estimateInr: 0 })).rejects.toThrow(TranslationInputError)
  })

  it('pauses and resumes without losing progress', async () => {
    await setTranslationPaused(true)
    expect(writeJobState).toHaveBeenCalledWith({ cursors: { product: 'c' }, paused: true })
  })
})
