import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  localizeRows: vi.fn(),
  contentLocaleFor: vi.fn(),
  recipientLocale: vi.fn(),
  getTranslator: vi.fn(),
}))
vi.mock('@/lib/i18n/content/overlay', () => ({ localizeRows: m.localizeRows, contentLocaleFor: m.contentLocaleFor }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: m.recipientLocale }))
vi.mock('@jeffi/i18n/load', () => ({ getTranslator: m.getTranslator }))

import { customerLines, forRecipient, listNames, oneForRecipient } from '@/lib/messaging/content'
import { ITEM_NAME } from '@/lib/i18n/content/entities/messaging'

const HINDI: Record<string, string> = { 'Brass Hook': 'पीतल का हुक', 'Steel Hinge': 'स्टील कब्ज़ा' }
const items = [
  { product_id: 'p1', name: 'Brass Hook' },
  { product_id: 'p2', name: 'Steel Hinge' },
]

beforeEach(() => {
  vi.clearAllMocks()
  m.contentLocaleFor.mockImplementation(async (l: string) => l)
  m.localizeRows.mockImplementation(async (rows: any[], locale: string) =>
    locale === 'hi' ? rows.map(r => ({ ...r, name: HINDI[r.name] ?? r.name })) : rows
  )
  m.getTranslator.mockResolvedValue((key: string, v: Record<string, unknown>) => `${v.list} और ${v.count} अन्य`)
})

describe('listNames', () => {
  it('lists up to three names, then counts the rest', () => {
    expect(listNames(['A', ' ', null, 'B'])).toBe('A, B')
    expect(listNames(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more')
    expect(listNames(['A', 'B', 'C'], undefined, 2)).toBe('A, B and 1 more')
  })

  it("says 'and N more' in the recipient's words when given a translator", () => {
    const t = vi.fn(() => 'A, B, C और 1 अन्य')
    expect(listNames(['A', 'B', 'C', 'D'], t as any)).toBe('A, B, C और 1 अन्य')
    expect(t).toHaveBeenCalledWith('items.more', { list: 'A, B, C', count: 1 })
  })
})

describe('forRecipient', () => {
  it('overlays the rows in the content language of the recipient', async () => {
    const out = await forRecipient(items, 'hi', ITEM_NAME)
    expect(out.map(i => i.name)).toEqual(['पीतल का हुक', 'स्टील कब्ज़ा'])
    expect(m.localizeRows).toHaveBeenCalledWith(items, 'hi', ITEM_NAME)
  })

  it('no rows, no locale or a failed read: the rows as they are', async () => {
    expect(await forRecipient([], 'hi', ITEM_NAME)).toEqual([])
    expect(await forRecipient(items, null, ITEM_NAME)).toBe(items)
    m.localizeRows.mockRejectedValueOnce(new Error('down'))
    expect(await forRecipient(items, 'hi', ITEM_NAME)).toBe(items)
    expect((await oneForRecipient(items[0], 'hi', ITEM_NAME)).name).toBe('पीतल का हुक')
  })
})

describe('customerLines', () => {
  it('an English reader gets English values and no translated variant', async () => {
    m.recipientLocale.mockResolvedValue('en')
    const lines = await customerLines(items, { preferred_locale: null })
    expect(lines.locale).toBe('en')
    expect(lines.names()).toEqual({ value: 'Brass Hook, Steel Hinge' })
    expect(lines.one()).toEqual({ value: 'Brass Hook' })
    expect(m.getTranslator).not.toHaveBeenCalled()
  })

  it('a Hindi reader: English values for the approved English template, Hindi for a translated one', async () => {
    m.recipientLocale.mockResolvedValue('hi')
    const lines = await customerLines([...items, { product_id: 'p3', name: 'Bolt' }, { product_id: 'p4', name: 'Nut' }], { preferred_locale: 'hi' })
    expect(m.recipientLocale).toHaveBeenCalledWith({ preferred: 'hi' })
    expect(lines.items[0].name).toBe('पीतल का हुक')
    expect(lines.names()).toEqual({ value: 'Brass Hook, Steel Hinge, Bolt and 1 more', localized: 'पीतल का हुक, स्टील कब्ज़ा, Bolt और 1 अन्य' })
    expect(lines.one(1)).toEqual({ value: 'Steel Hinge', localized: 'स्टील कब्ज़ा' })
  })
})
