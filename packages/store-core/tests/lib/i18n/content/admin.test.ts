import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
const queryMany = vi.fn()
const queryOne = vi.fn()
const getContentLocales = vi.fn()
const loadSources = vi.fn()
const requestTranslations = vi.fn()
const markChanged = vi.fn()
const drain = vi.fn()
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
  requestTranslations: (...a: unknown[]) => requestTranslations(...a),
  markChanged: (...a: unknown[]) => markChanged(...a),
  readJobState: () => readJobState(),
  writeJobState: (...a: unknown[]) => writeJobState(...a),
}))
vi.mock('@/lib/i18n/content/worker', () => ({ drainTranslationQueue: (...a: unknown[]) => drain(...a) }))
vi.mock('@/lib/i18n/content/entities/catalog-terms', () => ({ harvestCatalogTerms: vi.fn(async () => 0) }))

import {
  TranslationInputError,
  estimateUnits,
  translateRecord,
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
  requestTranslations.mockResolvedValue(1)
  drain.mockResolvedValue({ calls: 1, translated: 2, failed: 0, chargedInr: 0, stoppedBy: 'empty' })
  queryOne.mockResolvedValue({ n: '0' })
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

  it('removes the translation when the field is emptied', async () => {
    await saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: '   ', adminId: ADMIN })
    expect(query.mock.calls[0][0]).toContain('DELETE FROM content_translations')
    expect(query.mock.calls[0][1]).toEqual(['product', 'p1', 'name', 'hi'])
  })

  it("rejects text in another language's script", async () => {
    await expect(saveHumanTranslation({ entity: 'product', id: 'p1', field: 'name', locale: 'ta', text: 'हथौड़ा', adminId: ADMIN })).rejects.toMatchObject({ code: 'wrong_script' })
    expect(query).not.toHaveBeenCalled()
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

describe('translateRecord', () => {
  it('queues what was asked and translates a step of it', async () => {
    drain.mockResolvedValue({ calls: 2, translated: 4, failed: 0, chargedInr: 0.08, stoppedBy: 'budget' })
    queryOne.mockResolvedValue({ n: '3' })
    const out = await translateRecord({ entity: 'product', id: 'p1', engine: 'ai', fields: ['name'], locale: 'hi' })
    expect(requestTranslations).toHaveBeenCalledWith('product', ['p1'], { engine: 'ai', fields: ['name'], locales: ['hi'], force: undefined })
    expect(drain).toHaveBeenCalledWith(expect.objectContaining({ entity: 'product', ids: ['p1'], engine: 'ai' }))
    expect(out).toEqual({ translated: 4, failed: 0, remaining: 3, chargedInr: 0.08, stoppedBy: 'budget' })
  })

  it('does not queue again on resume', async () => {
    await translateRecord({ entity: 'product', id: 'p1', engine: 'free', resume: true })
    expect(requestTranslations).not.toHaveBeenCalled()
  })

  it('withdraws the request when the engine refuses', async () => {
    drain.mockResolvedValue({ calls: 0, translated: 0, failed: 0, chargedInr: 0, stoppedBy: 'wallet' })
    const out = await translateRecord({ entity: 'product', id: 'p1', engine: 'ai' })
    expect(out.remaining).toBe(0)
    expect(query.mock.calls[0][0]).toContain('DELETE FROM content_translations')
    expect(markChanged).toHaveBeenCalledWith('product', ['p1'])
  })

  it('rejects fields and languages that are not translated', async () => {
    await expect(translateRecord({ entity: 'product', id: 'p1', engine: 'free', fields: ['sku'] })).rejects.toThrow(TranslationInputError)
    await expect(translateRecord({ entity: 'product', id: 'p1', engine: 'free', locale: 'gu' })).rejects.toThrow(TranslationInputError)
  })
})

describe('job state controls', () => {
  it('starts a backfill and clears a pause', async () => {
    readJobState.mockResolvedValue({ paused: true, cursors: { product: 'c' } })
    const b = await startBackfill({ adminId: ADMIN, estimateInr: 12.5, engine: 'ai' })
    expect(b).toMatchObject({ status: 'running', engine: 'ai', estimateInr: 12.5, after: {}, done: {} })
    expect(writeJobState).toHaveBeenCalledWith(expect.objectContaining({ paused: false, cursors: { product: 'c' }, backfill: b }))
  })

  it('refuses a backfill for a one-language store', async () => {
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    await expect(startBackfill({ adminId: null, estimateInr: 0, engine: 'free' })).rejects.toThrow(TranslationInputError)
  })

  it('pauses and resumes without losing progress', async () => {
    await setTranslationPaused(true)
    expect(writeJobState).toHaveBeenCalledWith({ cursors: { product: 'c' }, paused: true })
  })
})
