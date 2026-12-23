// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { decodeText, fileKindOf, sniff, textFlavor } from '@/lib/finance/bank-statements/sniff'
import { enc } from './_fixtures'

const bytes = (...b: number[]) => new Uint8Array(b)

describe('sniff', () => {
  it('finds a PDF header, even after leading junk', () => {
    expect(sniff(enc('%PDF-1.4\n1 0 obj'))).toEqual({ kind: 'pdf' })
    expect(sniff(enc('\r\n\r\n%PDF-1.7\n'))).toEqual({ kind: 'pdf' })
  })

  it('tells workbook containers apart', () => {
    expect(sniff(bytes(0x50, 0x4b, 0x03, 0x04, 0, 0))).toEqual({ kind: 'workbook', container: 'zip' })
    expect(sniff(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0))).toEqual({ kind: 'workbook', container: 'cfb' })
    expect(sniff(bytes(0x09, 0x08, 0x10, 0x00))).toEqual({ kind: 'workbook', container: 'biff' })
  })

  it.each([
    ['an image', bytes(0x89, 0x50, 0x4e, 0x47, 1, 2, 3)],
    ['an image', bytes(0xff, 0xd8, 0xff, 0xe0, 0)],
    ['a compressed archive', bytes(0x1f, 0x8b, 8, 0)],
    ['not a text', bytes(0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7)],
  ])('refuses %s', (what, b) => {
    const s = sniff(b)
    expect(s.kind).toBe('unknown')
    if (s.kind === 'unknown') expect(s.detail).toContain(what)
  })

  it('names the text flavour', () => {
    expect(textFlavor('OFXHEADER:100\nDATA:OFXSGML\n<OFX>')).toBe('ofx')
    expect(textFlavor('<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>')).toBe('camt053')
    expect(textFlavor('<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">')).toBe('spreadsheetml')
    expect(textFlavor('<html><table><tr><td>Date</td></tr></table></html>')).toBe('html')
    expect(textFlavor(':20:STMT1\n:25:HDFC0001234/123\n:28C:1\n:60F:C240331INR100,00\n')).toBe('mt940')
    expect(textFlavor('Date,Narration,Amount\n01/04/2024,UPI,10\n')).toBe('delimited')
  })

  it('decodes UTF-8 and UTF-16 with a BOM, and Windows-1252 without one', () => {
    expect(decodeText(bytes(0xef, 0xbb, 0xbf, 0x41, 0x42))).toBe('AB')
    expect(decodeText(bytes(0xff, 0xfe, 0x41, 0, 0x42, 0))).toBe('AB')
    expect(decodeText(bytes(0xfe, 0xff, 0, 0x41, 0, 0x42))).toBe('AB')
    expect(decodeText(bytes(0x43, 0x61, 0x66, 0xe9))).toBe('Café')
  })

  it('reports what the file really is, keeping a bank "Excel" that is text as xls', () => {
    const html = sniff(enc('<table><tr><td>Date</td></tr></table>'))
    const text = sniff(enc('Date,Amount\n'))
    const mt940 = sniff(enc(':20:S\n:25:A/1\n:60F:C240331INR1,00\n'))
    expect(fileKindOf(html, 'statement.xls')).toBe('xls')
    expect(fileKindOf(html, 'statement')).toBe('xls')
    expect(fileKindOf(text, 'statement.xls')).toBe('xls')
    expect(fileKindOf(text, 'statement.txt')).toBe('txt')
    expect(fileKindOf(text, 'statement.csv')).toBe('csv')
    expect(fileKindOf(mt940, 'statement.txt')).toBe('mt940')
    expect(fileKindOf({ kind: 'workbook', container: 'zip' }, 'a.xls')).toBe('xlsx')
    expect(fileKindOf({ kind: 'workbook', container: 'cfb' }, 'a.xlsx')).toBe('xls')
    expect(fileKindOf({ kind: 'pdf' }, 'a.csv')).toBe('pdf')
  })
})
