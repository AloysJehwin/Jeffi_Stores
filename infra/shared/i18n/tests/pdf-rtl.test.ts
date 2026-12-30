import { describe, expect, it } from 'vitest'
import { applyScriptFonts, drawableLocale, type ScriptFont } from '../src/pdf-fonts'
import { placeLines } from '../src/pdf-rtl'

const arabic: ScriptFont = { script: 'Arabic', family: 'NotoSansArabic', regular: '/f/Ar-Regular.ttf', bold: '/f/Ar-Bold.ttf' }

/** Every character one unit wide: the pieces as they stand on the paper, from left to right. */
const lines = (text: string, rtl: boolean, max: number | null = null) =>
  placeLines(text, rtl, max, t => [...t].length).map(line => line.pieces.map(p => p.text))

describe('the order of the words on a line', () => {
  it('runs Arabic from right to left and keeps numbers, amounts, codes and names in one piece', () => {
    expect(lines('رقم الفاتورة INV/DE/9', true)).toEqual([['INV/DE/9', 'الفاتورة', 'رقم']])
    expect(lines('الهاتف: +49 151 2345', true)).toEqual([['+49', '151', '2345', ':', 'الهاتف']])
    expect(lines('الخصم -€42.00', true)).toEqual([['-€42.00', 'الخصم']])
    expect(lines('3 × 42.00 EUR للقطعة', true)).toEqual([['للقطعة', '3', '×', '42.00', 'EUR']])
  })

  it('turns brackets with the words around them', () => {
    expect(lines('المرسل إليه (الشحن)', true)).toEqual([['(', 'الشحن', ')', 'إليه', 'المرسل']])
    expect(lines('الخصم (10%)', true)).toEqual([['(', '10%', ')', 'الخصم']])
  })

  it('leaves a Latin paper from left to right, with an Arabic name or address turned in its place', () => {
    expect(lines('Buyer: ليلى حسن (VIP)', false)).toEqual([['Buyer:', 'حسن', 'ليلى', '(VIP)']])
    expect(lines('شارع 12', false)).toEqual([['12', 'شارع']])
    expect(lines('برج المرسى (الطابق 7)', false)).toEqual([['(', '7', 'الطابق', ')', 'المرسى', 'برج']])
  })

  it('fills lines in reading order and cuts only a word that is wider than the line', () => {
    expect(lines('حامل لابتوب قابل للطي', true, 12)).toEqual([['لابتوب', 'حامل'], ['للطي', 'قابل']])
    expect(lines('رقم ABCDEFGHIJ', true, 6)).toEqual([['رقم'], ['ABCDEF'], ['GHIJ']])
  })
})

describe('an Arabic page', () => {
  function page() {
    const calls: unknown[][] = []
    const doc: any = { page: { width: 100, margins: { right: 10 } }, x: 0, y: 0, _fontSize: 10, _font: { ascender: 700 }, currentLineHeight: () => 11 }
    for (const name of ['font', 'text', 'rect', 'moveTo', 'lineTo', 'image', 'link', 'save', 'restore', 'translate', 'rotate']) {
      doc[name] = (...args: unknown[]) => {
        if (name !== 'font') calls.push([name, ...args])
        return doc
      }
    }
    doc.widthOfString = (text: string) => [...text].length
    doc.heightOfString = () => 11
    applyScriptFonts(doc, [arabic], 'ar')
    calls.length = 0
    return { doc, calls }
  }

  it('mirrors shapes, lines, pictures and texts', () => {
    const { doc, calls } = page()
    doc.rect(10, 5, 30, 20)
    doc.moveTo(10, 5).lineTo(40, 5)
    doc.image('logo', 10, 5, { fit: [20, 20] })
    doc.text('INV/9', 10, 5, { width: 30 })
    doc.text('42.00', 60, 5, { width: 30, align: 'right' })
    expect(calls).toEqual([
      ['rect', 60, 5, 30, 20],
      ['moveTo', 90, 5],
      ['lineTo', 60, 5],
      ['image', 'logo', 70, 5, { fit: [20, 20], align: 'right' }],
      ['text', 'INV/9', 60, 5, { width: 30, align: 'right' }],
      ['text', '42.00', 10, 5, { width: 30, align: 'left' }],
    ])
  })

  it('draws an Arabic text word by word from the right edge of its box, on one baseline, and moves on below it', () => {
    const { doc, calls } = page()
    doc.text('رقم INV/9', 10, 5, { width: 30 })
    const onLine = { lineBreak: false, baseline: 'alphabetic' }
    expect(calls).toEqual([
      ['text', 'INV/9', 81, 12, onLine],
      ['text', 'رقم', 87, 12, onLine],
    ])
    expect([doc.x, doc.y]).toEqual([10, 19])
    expect(doc.widthOfString('رقم INV/9')).toBe(9)
    expect(doc.heightOfString('رقم INV/9', { width: 6 })).toBe(28)
  })

  it('leaves a stamp drawn across the page where it is', () => {
    const { doc, calls } = page()
    doc.save()
    doc.translate(50, 50)
    doc.rect(-20, -5, 40, 10)
    doc.restore()
    doc.rect(0, 0, 10, 10)
    expect(calls.filter(c => c[0] === 'rect')).toEqual([['rect', -20, -5, 40, 10], ['rect', 90, 0, 10, 10]])
  })

  it('is for the papers that ask for it: everything else in Arabic stays English', () => {
    expect(drawableLocale('ar', [arabic])).toBe('en')
    expect(drawableLocale('ar', [arabic], { mirrored: true })).toBe('ar')
    expect(drawableLocale('ar', [], { mirrored: true })).toBe('en')
  })
})
