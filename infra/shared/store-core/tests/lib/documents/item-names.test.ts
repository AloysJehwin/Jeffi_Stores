import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { sourceHash } from '@/lib/i18n/content/source'
import { nameTranslations, withLocalName } from '@/lib/documents/item-names'

const mockQueryMany = vi.mocked(queryMany)

describe('document line names', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads nothing for an English document', async () => {
    expect((await nameTranslations(['Hammer'], 'en')).size).toBe(0)
    expect(mockQueryMany).not.toHaveBeenCalled()
  })

  it('matches the name kept on the line by its source hash', async () => {
    mockQueryMany.mockResolvedValueOnce([
      { source_hash: sourceHash('Hammer'), text: 'हथौड़ा' },
      { source_hash: sourceHash('Rope'), text: 'Rope' },
    ] as any)
    const names = await nameTranslations(['Hammer', ' Rope ', null, ''], 'hi')
    const [sql, params] = mockQueryMany.mock.calls[0]
    expect(sql).toContain("entity = 'product' AND field = 'name'")
    expect(params).toEqual(['hi', [sourceHash('Hammer'), sourceHash('Rope')]])
    expect([...names]).toEqual([['Hammer', 'हथौड़ा']])
  })

  it('never throws: a failed read leaves the names as sold', async () => {
    mockQueryMany.mockRejectedValueOnce(new Error('no table'))
    expect((await nameTranslations(['Hammer'], 'ta')).size).toBe(0)
  })

  it('keeps the label and adds the translation below it', () => {
    const names = new Map([['Hammer', 'हथौड़ा']])
    expect(withLocalName('Hammer — Large', 'Hammer', names)).toBe('Hammer — Large\nहथौड़ा')
    expect(withLocalName('Rope', 'Rope', names)).toBe('Rope')
    expect(withLocalName('Rope', null, names)).toBe('Rope')
  })
})
