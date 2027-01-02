import { describe, it, expect } from 'vitest'
import { DEFAULT_DOCUMENT_NAMES, SaveDocumentNames, contentDisposition, documentFileName, fileNameFrom, nameRuleProblem, parseDocumentNames, readDocumentNames, type DocumentNames } from '../src/document-names'

// 1 Jan, 23:40 in Berlin is already 2 Jan in India.
const at = new Date('2027-01-01T22:40:00Z')
const facts = { number: 'ORD/2027/0042', party: 'Asha & Sons', store: 'Test Store', at, timeZone: 'Asia/Kolkata' }
const rule = (all: string, more: Partial<DocumentNames> = {}): DocumentNames => ({ ...DEFAULT_DOCUMENT_NAMES, all, ...more })

describe('documentFileName', () => {
  it('names the document, its number and the day in the store', () => {
    expect(documentFileName(DEFAULT_DOCUMENT_NAMES, 'packing_slip', facts, 'pdf')).toBe('Packing-slip_ORD-2027-0042_2027-01-02.pdf')
    expect(documentFileName(DEFAULT_DOCUMENT_NAMES, 'packing_slip', { ...facts, timeZone: 'Europe/Berlin' }, 'pdf')).toBe('Packing-slip_ORD-2027-0042_2027-01-01.pdf')
  })

  it('leaves out a part without a value, with the separator before it', () => {
    expect(documentFileName(DEFAULT_DOCUMENT_NAMES, 'shelf_labels', { at, timeZone: 'UTC' }, 'pdf')).toBe('Shelf-labels_2027-01-01.pdf')
    expect(documentFileName(rule('{number} - {document}'), 'brochure', { title: 'New arrivals', at, timeZone: 'UTC' }, 'pdf')).toBe('New-arrivals.pdf')
    expect(documentFileName(rule('Bill {number}_{date}'), 'invoice', { at, timeZone: 'UTC' }, 'pdf')).toBe('Bill_2027-01-01.pdf')
  })

  it("takes a kind's own rule, the store's words and its way to write a date", () => {
    const names = rule('{document}_{date}', { date: 'dmon', kinds: { invoice: 'Rechnung {number} {party} {store} {time}' } })
    expect(documentFileName(names, 'invoice', facts, 'pdf')).toBe('Rechnung ORD-2027-0042 Asha-&-Sons Test-Store 04-10.pdf')
    expect(documentFileName(names, 'quotation', facts, 'pdf')).toBe('Quotation_02-Jan-2027.pdf')
    expect(documentFileName({ ...names, date: 'dmy' }, 'list', { ...facts, title: 'Orders' }, 'csv')).toBe('Orders_02-01-2027.csv')
  })

  it('takes a value or a rule full of separators without stalling', () => {
    const many = (sign: string) => `${sign.repeat(100_000)}x`
    expect(documentFileName(rule('{party}'), 'invoice', { ...facts, party: `a${many('.')}` }, 'pdf')).toBe('a.pdf')
    expect(documentFileName(rule(`{store}${many(' ')}{mark}`), 'invoice', { ...facts, store: '' }, 'pdf')).toBe('x.pdf')
    expect(documentFileName(rule(`${many('_')}{number}`), 'invoice', { at, timeZone: 'UTC' }, 'pdf')).toBe('x.pdf')
  })

  it('keeps what marks a cancelled paper, and a name every computer takes', () => {
    expect(documentFileName(rule('{date}'), 'invoice', { ...facts, mark: 'CANCELLED' }, 'pdf')).toBe('2027-01-02-CANCELLED.pdf')
    const long = documentFileName(rule('{party}: {document}?'), 'invoice', { ...facts, party: '../x"y\n'.repeat(60) }, 'pdf')
    expect(long).not.toMatch(/["\n:?/\\]/)
    expect(long.length).toBeLessThanOrEqual(154)
  })
})

describe('the rule itself', () => {
  it('says what is wrong', () => {
    expect(['', 'invoice', '{document}_{phone}', '{document', 'x'.repeat(121)].map(nameRuleProblem)).toEqual(['empty', 'noPart', 'unknownPart', 'unknownPart', 'tooLong'])
    expect(nameRuleProblem('{date} {document}')).toBeNull()
  })

  it('is read from the store, and falls back when it is missing, broken or out of reach', async () => {
    const own = rule('{date}_{document}', { kinds: { list: '{document}' } })
    expect(parseDocumentNames(JSON.stringify(own))).toEqual(own)
    for (const raw of [null, '{', '{"all":"{nope}","date":"ymd","kinds":{}}']) expect(parseDocumentNames(raw)).toEqual(DEFAULT_DOCUMENT_NAMES)
    expect(await readDocumentNames({ query: async () => { throw new Error('down') } })).toEqual(DEFAULT_DOCUMENT_NAMES)
    expect(SaveDocumentNames.safeParse({ ...own, kinds: { passport: '{date}' } }).success).toBe(false)
  })
})

describe('the download header', () => {
  it('carries letters of any language, and is read back whole', () => {
    const res = (h: string) => ({ headers: { get: () => h } })
    expect(contentDisposition('Invoice_1.pdf')).toBe('attachment; filename="Invoice_1.pdf"')
    const wide = contentDisposition('விலைப்பட்டியல்_1.pdf', true)
    expect(wide).toMatch(/^inline; filename="[\x20-\x7e]+"; filename\*=UTF-8''/)
    expect(fileNameFrom(res(wide), 'x.pdf')).toBe('விலைப்பட்டியல்_1.pdf')
    expect(fileNameFrom(res('attachment; filename="a b.pdf"'), 'x.pdf')).toBe('a b.pdf')
    expect(fileNameFrom({}, 'x.pdf')).toBe('x.pdf')
  })
})
