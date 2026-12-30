import { describe, it, expect } from 'vitest'
import { ENGLISH_TEXT, docText, documentLocale, localeColumns } from '../src/documents'

describe('document text', () => {
  it('goes in the recipient language over the store default', () => {
    expect(documentLocale({ recipient_locale: 'ta', store_locale: 'hi' })).toBe('ta')
    expect(documentLocale({ store_locale: 'hi' })).toBe('hi')
    expect(documentLocale({ locale: 'bn', recipient_locale: 'ta' })).toBe('bn')
    expect(documentLocale({})).toBe('en')
  })

  it('words a document in its language, statutory wording in both', async () => {
    expect(await docText('en')).toBe(ENGLISH_TEXT)
    const hi = await docText('hi')
    expect(hi.local).toBe(true)
    expect(hi.t('packingSlip.title')).toBe('पैकिंग स्लिप')
    expect(hi.both('receipt.total')).toBe('TOTAL / कुल')
  })

  it("brings the shop's words for units in another language, none in English", async () => {
    expect((await docText('en')).units).toBeNull()
    const de = await docText('de')
    expect([de.units?.('pc'), de.units?.('set')]).toEqual(['Stk.', 'Set'])
  })

  it('selects the recipient through users and the store default', () => {
    expect(localeColumns('users.id = o.user_id')).toContain('WHERE users.id = o.user_id AND preferred_locale IS NOT NULL')
    expect(localeColumns()).not.toContain('recipient_locale')
  })
})
