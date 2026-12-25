import { describe, it, expect } from 'vitest'
import { lineRateLabels } from '../src/lib/tax-table'

const paper = (lines: { name: string; rate: number }[]) => ({ lines: lines.map(l => ({ ...l, taxable: 0, amount: 0 })), included: true, added: 0 })

describe('lineRateLabels', () => {
  it('names each line its rate when the lines carry more than one', () => {
    expect(lineRateLabels(paper([{ name: 'VAT', rate: 19 }, { name: 'VAT', rate: 7 }]), [7, '19.00', 7], 'en')).toEqual(['VAT 7%', 'VAT 19%', 'VAT 7%'])
  })

  it('adds up the taxes that make a line rate, as a provincial tax on the federal one', () => {
    expect(lineRateLabels(paper([{ name: 'GST', rate: 5 }, { name: 'PST', rate: 7 }]), [12, 5], 'en')).toEqual(['GST 5% + PST 7%', 'GST 5%'])
  })

  it('names nothing with one rate, an unknown rate, a rate no tax line holds, or two taxes that fit alike', () => {
    const vat = paper([{ name: 'VAT', rate: 19 }, { name: 'VAT', rate: 7 }])
    expect(lineRateLabels(vat, [19, 19], 'en')).toEqual([null, null])
    expect(lineRateLabels(vat, [19, null], 'en')).toEqual([null, null])
    expect(lineRateLabels(vat, [19, 10], 'en')).toEqual([null, null])
    expect(lineRateLabels(null, [19, 7], 'en')).toEqual([null, null])
    expect(lineRateLabels(paper([{ name: 'GST', rate: 5 }, { name: 'QST', rate: 5 }, { name: 'VAT', rate: 19 }]), [5, 19], 'en')).toEqual([null, null])
  })
})
