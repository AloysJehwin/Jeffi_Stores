import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'

vi.mock('@jeffi/tenancy', () => ({ queryMany: vi.fn() }))

import { queryMany } from '@jeffi/tenancy'
import { inDocumentLanguage, nameTranslations } from '../../src/lib/item-names.js'

const hash = (s: string) => createHash('sha256').update(s.trim()).digest('hex')

beforeEach(() => vi.resetAllMocks())

describe('nameTranslations', () => {
  it('looks up the exact names sold, by source hash, in the given language', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ source_hash: hash('Brass Hook'), text: 'पीतल का हुक' }] as any)
    const names = await nameTranslations(['Brass Hook', ' ', null, 'Custom fitting'], 'hi')
    expect([...names]).toEqual([['Brass Hook', 'पीतल का हुक']])
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain("entity = 'product' AND field = 'name'")
    expect(sql).toContain("status IN ('ready', 'stale')")
    expect(params).toEqual(['hi', [hash('Brass Hook'), hash('Custom fitting')]])
  })

  it('no names, a failed read or a translation equal to the name: nothing', async () => {
    expect((await nameTranslations([], 'hi')).size).toBe(0)
    expect(queryMany).not.toHaveBeenCalled()
    vi.mocked(queryMany).mockRejectedValueOnce(new Error('down'))
    expect((await nameTranslations(['A'], 'hi')).size).toBe(0)
    vi.mocked(queryMany).mockResolvedValueOnce([{ source_hash: hash('Kurta'), text: 'Kurta' }] as any)
    expect((await nameTranslations(['Kurta'], 'hi')).size).toBe(0)
  })
})

describe('inDocumentLanguage', () => {
  const items = [{ product_name: 'Brass Hook', qty: 2 }, { product_name: 'Custom fitting', qty: 1 }]

  it("tax records keep the name sold under and add the customer's below it", async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ source_hash: hash('Brass Hook'), text: 'பித்தளை கொக்கி' }] as any)
    const out = await inDocumentLanguage(items, { recipient_locale: 'ta', store_locale: 'en' }, 'product_name', 'both')
    expect(out).toEqual([{ product_name: 'Brass Hook\nபித்தளை கொக்கி', qty: 2 }, { product_name: 'Custom fitting', qty: 1 }])
    expect(vi.mocked(queryMany).mock.calls[0][1]?.[0]).toBe('ta')
  })

  it('a quotation shows only the translation', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ source_hash: hash('Brass Hook'), text: 'पीतल का हुक' }] as any)
    const out = await inDocumentLanguage([{ description: 'Brass Hook' }], { recipient_locale: 'hi' }, 'description', 'replace')
    expect(out).toEqual([{ description: 'पीतल का हुक' }])
  })
})
