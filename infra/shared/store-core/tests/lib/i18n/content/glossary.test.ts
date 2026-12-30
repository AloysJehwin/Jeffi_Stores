import { describe, it, expect, vi, beforeEach } from 'vitest'

const queryMany = vi.fn()
const getContentLocales = vi.fn()
vi.mock('@/lib/shared/db', () => ({ queryMany: (...a: unknown[]) => queryMany(...a) }))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: () => getContentLocales() }))

import { listGlossary } from '@/lib/i18n/content/glossary'

beforeEach(() => {
  vi.clearAllMocks()
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi', 'ta'] })
  queryMany.mockResolvedValue([{ id: 'blue', text: 'Blue', translations: { hi: { text: 'नीला', status: 'ready', origin: 'machine' } }, total: '61' }])
})

describe('listGlossary', () => {
  it('reads one page of terms with their translations in every store language', async () => {
    const res = await listGlossary({})
    const [sql, params] = queryMany.mock.calls[0]
    expect(params).toEqual([['hi', 'ta'], 0])
    expect(sql).not.toMatch(/WHERE t\.text ILIKE|HAVING/)
    expect(res).toMatchObject({ total: 61, page: 1, pageSize: 50, terms: [{ id: 'blue', translations: { hi: { text: 'नीला' } } }] })
  })

  it('searches the term and its translations, escaping LIKE wildcards', async () => {
    await listGlossary({ q: ' 50%_off ', page: 2 })
    const [sql, params] = queryMany.mock.calls[0]
    expect(params).toEqual([['hi', 'ta'], 50, '%50\\%\\_off%'])
    expect(sql).toMatch(/t\.text ILIKE \$3 OR EXISTS/)
    expect(sql).toMatch(/x\.text ILIKE \$3/)
  })

  it('filters on the chosen language, falling back to the first', async () => {
    await listGlossary({ filter: 'review', locale: 'ta' })
    expect(queryMany.mock.calls[0][1]).toEqual([['hi', 'ta'], 0, 'ta'])
    expect(queryMany.mock.calls[0][0]).toMatch(/HAVING count\(\*\) FILTER \(WHERE ct\.locale = \$3 AND ct\.origin = 'machine'/)
    await listGlossary({ filter: 'missing', locale: 'fr', q: 'x' })
    expect(queryMany.mock.calls[1][1]).toEqual([['hi', 'ta'], 0, '%x%', 'hi'])
    expect(queryMany.mock.calls[1][0]).toMatch(/ct\.locale = \$4 AND ct\.text IS NOT NULL\) = 0/)
  })

  it('reads nothing for a one-language store', async () => {
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    expect(await listGlossary({ q: 'x' })).toMatchObject({ terms: [], total: 0 })
    expect(queryMany).not.toHaveBeenCalled()
  })
})
