import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = { query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }
const getContentLocales = vi.fn()
vi.mock('react', async () => ({ ...(await vi.importActual<any>('react')), cache: (fn: any) => fn }))
vi.mock('@/lib/shared/db', () => ({
  query: (...a: unknown[]) => db.query(...a),
  queryMany: (...a: unknown[]) => db.queryMany(...a),
  queryOne: (...a: unknown[]) => db.queryOne(...a),
}))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: () => getContentLocales() }))

import { harvestCatalogTerms, harvestSql, termLabel, termRecord, termTranslations } from '@/lib/i18n/content/entities/catalog-terms'

beforeEach(() => {
  db.query.mockReset()
  db.queryMany.mockReset()
  db.queryOne.mockReset()
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi'] })
})

describe('harvestSql', () => {
  it('collects every attribute, spec and option text of live products', () => {
    const sql = harvestSql(null)
    expect(sql).toContain('INSERT INTO catalog_terms (id, text)')
    expect(sql).toContain('ON CONFLICT (id) DO UPDATE SET seen_at = now()')
    expect(sql).toContain('p.specifications')
    expect(sql).toContain('product_variants')
    expect(sql).toContain('product_sub_variants')
    expect(sql).not.toContain('updated_at >')
  })

  it('takes only recent changes when given a time', () => {
    const sql = harvestSql(`now() - interval '20 minutes'`)
    expect(sql).toContain(`p.updated_at > now() - interval '20 minutes'`)
    expect(sql).toContain('v.updated_at >')
    expect(sql).toContain('s.updated_at >')
  })
})

describe('harvestCatalogTerms', () => {
  it('does nothing on a one-language store', async () => {
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    expect(await harvestCatalogTerms()).toBe(0)
    expect(db.queryOne).not.toHaveBeenCalled()
  })

  it('runs a full pass first, dropping texts no product uses any more', async () => {
    db.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ now: '2026-12-06 10:00:00+00' })
    db.query.mockResolvedValue({ rowCount: 5 })
    expect(await harvestCatalogTerms()).toBe(5)
    expect(db.query.mock.calls[0][0]).not.toContain('updated_at >')
    expect(db.query.mock.calls[1]).toEqual(['DELETE FROM catalog_terms WHERE seen_at < $1::timestamptz', ['2026-12-06 10:00:00+00']])
    expect(db.query.mock.calls[2][1][0]).toBe('cron_catalog_terms')
  })

  it('takes only recent changes within a day of the last full pass', async () => {
    db.queryOne.mockResolvedValueOnce({ value: JSON.stringify({ fullAt: new Date().toISOString() }) }).mockResolvedValueOnce({ now: 'x' })
    db.query.mockResolvedValue({ rowCount: 2 })
    expect(await harvestCatalogTerms()).toBe(2)
    expect(db.query).toHaveBeenCalledTimes(1)
    expect(db.query.mock.calls[0][0]).toContain('updated_at >')
  })

  it('skips with ifNever once a full pass has run', async () => {
    db.queryOne.mockResolvedValueOnce({ value: JSON.stringify({ fullAt: new Date().toISOString() }) })
    expect(await harvestCatalogTerms({ ifNever: true })).toBe(0)
    expect(db.query).not.toHaveBeenCalled()
  })
})

describe('termTranslations', () => {
  it('reads each distinct term once, keyed by its id', async () => {
    db.queryMany.mockResolvedValue([{ entity_id: 'stainless steel', text: 'स्टेनलेस स्टील' }])
    const map = await termTranslations(['Stainless_Steel', 'Stainless steel', 'ab', 42, null], 'hi')
    expect(db.queryMany.mock.calls[0][1]).toEqual(['hi', ['stainless steel']])
    expect(map.get('stainless steel')).toBe('स्टेनलेस स्टील')
  })

  it('is empty for the content language, no terms or a failed read', async () => {
    expect((await termTranslations(['Steel'], null)).size).toBe(0)
    expect((await termTranslations(['ab'], 'hi')).size).toBe(0)
    expect(db.queryMany).not.toHaveBeenCalled()
    db.queryMany.mockRejectedValue(new Error('no table'))
    expect((await termTranslations(['Steel'], 'hi')).size).toBe(0)
  })
})

describe('termLabel / termRecord', () => {
  const map = new Map([['stainless steel', 'स्टेनलेस स्टील']])

  it('gives the translation or the text itself', () => {
    expect(termLabel(map, 'Stainless_Steel')).toBe('स्टेनलेस स्टील')
    expect(termLabel(map, 'Brass')).toBe('Brass')
    expect(termLabel(new Map(), 'Brass')).toBe('Brass')
  })

  it('turns the map into a plain object for client components', () => {
    expect(termRecord(map)).toEqual({ 'stainless steel': 'स्टेनलेस स्टील' })
  })
})
