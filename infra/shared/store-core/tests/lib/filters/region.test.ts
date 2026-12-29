import { describe, it, expect } from 'vitest'
import type { FilterField } from '@jeffi/list-filters/client'
import { INVOICE_FIELDS, PO_FIELDS, QUOTATION_FIELDS } from '@jeffi/list-filters/fields'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'
import { MONEY_UNIT, priceUnits, regionFields, regionPlaceholder } from '@/lib/filters/region'
import { AGENT_LOG_FIELDS } from '@/lib/filters/fields/agent'
import { AUDIT_FIELDS } from '@/lib/filters/fields/audit'
import { LEDGER_FIELDS, VALUATION_FIELDS } from '@/lib/filters/fields/inventory'
import { ORDER_FIELDS } from '@/lib/filters/fields/orders'
import type { ReturnsRegion } from '@/lib/export/region'

const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as StoreRegion

const FIELDS: FilterField[] = [
  { name: 'total', label: 'Order total', type: 'range', unit: MONEY_UNIT },
  { name: 'qty', label: 'Quantity', type: 'range' },
  { name: 'gst', label: 'GST %', type: 'multi-select', options: [{ value: '5', label: '5%' }] },
  { name: 'pincode', label: 'Pincode', type: 'text', placeholder: 'Pincode or city' },
  { name: 'created', label: 'Created (IST)', type: 'date-range' },
  {
    name: 'tier',
    label: 'Tier',
    type: 'select',
    options: [
      { value: 'vip', label: 'VIP (₹50k+)' },
      { value: 'new', label: 'New' },
    ],
  },
]

const byName = (fields: FilterField[], name: string) => fields.find(f => f.name === name)

describe('regionFields', () => {
  it('signs money ranges in rupees and changes nothing else for an Indian store or none', () => {
    for (const region of [INDIA_REGION, undefined]) {
      const out = regionFields(FIELDS, region)
      expect(byName(out, 'total')!.unit).toBe('₹')
      expect(out.map(f => f.label)).toEqual(FIELDS.map(f => f.label))
      expect(byName(out, 'tier')!.options).toHaveLength(2)
    }
  })

  it('hands back the same list when nothing is money', () => {
    const plain = FIELDS.filter(f => f.unit !== MONEY_UNIT)
    expect(regionFields(plain, INDIA_REGION)).toBe(plain)
  })

  it('abroad signs money in the store currency, drops the GST rate and rupee-sized choices, and uses local words', () => {
    const out = regionFields(FIELDS, DE)
    expect(byName(out, 'total')!.unit).toBe('€')
    expect(byName(out, 'gst')).toBeUndefined()
    expect(byName(out, 'pincode')).toMatchObject({ label: 'Postal code', placeholder: 'Postal code or city' })
    expect(byName(out, 'created')!.label).toBe('Created (Berlin time)')
    expect(byName(out, 'tier')!.options).toEqual([{ value: 'new', label: 'New' }])
  })

  it('abroad offers no Indian way to pay, marketplace or e-way bill', () => {
    const opts = (...values: string[]) => values.map(value => ({ value, label: value }))
    const trade: FilterField[] = [
      { name: 'payment_mode', label: 'Payment mode', type: 'multi-select', options: opts('razorpay', 'cod', 'cash', 'upi', 'card', 'bank_transfer') },
      { name: 'source', label: 'Source', type: 'multi-select', options: opts('online', 'business', 'amazon', 'myntra') },
      { name: 'brand', label: 'Brand', type: 'multi-select', options: opts('amazon', 'bosch') },
      { name: 'cod_pending', label: 'COD pending remittance', type: 'boolean' },
      { name: 'eway', label: 'E-way bill', type: 'toggle' },
      { name: 'prime', label: 'Prime', type: 'toggle', section: 'Marketplace' },
      { name: 'shipment_status', label: 'Shipment status', type: 'multi-select', options: opts('in_transit', 'delivered', 'rto_initiated', 'rto_delivered') },
      { name: 'rto', label: 'Returned to origin', type: 'boolean' },
    ]
    expect(regionFields(trade, INDIA_REGION)).toBe(trade)
    expect(regionFields(trade, DE).map(f => [f.name, f.options?.map(o => o.value)])).toEqual([
      ['payment_mode', ['cash', 'card', 'bank_transfer']],
      ['source', ['online', 'business']],
      ['brand', ['amazon', 'bosch']],
      ['shipment_status', ['in_transit', 'delivered']],
    ])
    // A store abroad with Ship24 connected hears of parcels on their way back.
    const ship24 = regionFields(trade, { ...DE, returnLegs: true })
    expect(byName(ship24, 'shipment_status')?.options?.map(o => o.value)).toEqual(['in_transit', 'delivered', 'rto_initiated', 'rto_delivered'])
    expect(byName(ship24, 'rto')).toBeTruthy()
  })

  it("says a parcel's way back in plain words abroad", () => {
    const field: FilterField = { name: 'shipment_status', label: 'Shipment status', type: 'multi-select', options: [['rto_initiated', 'RTO initiated'], ['rto_in_transit', 'RTO in transit'], ['rto_out_for_return', 'RTO out for return'], ['rto_delivered', 'RTO delivered']].map(([value, label]) => ({ value, label })) }
    const labels = (region: ReturnsRegion) => regionFields([field], region)[0].options?.map(o => o.label)
    expect(labels({ ...DE, returnLegs: true })).toEqual(['Return initiated', 'Returning to origin', 'Out for return', 'Returned to origin'])
    expect(labels(INDIA_REGION)).toEqual(['RTO initiated', 'RTO in transit', 'RTO out for return', 'RTO delivered'])
  })

  it('puts a hint made of its label in the store words too', () => {
    const US = { country: 'US', isIndia: false, ...defaultsForCountry('US') } as StoreRegion
    const postcode = (region: StoreRegion) => byName(regionFields(ORDER_FIELDS, region), 'pincode')
    expect(postcode(DE)).toMatchObject({ label: 'Postal code', placeholder: 'Any postal code' })
    expect(postcode(US)).toMatchObject({ label: 'ZIP code', placeholder: 'Any ZIP code' })
    expect(postcode(INDIA_REGION)).toMatchObject({ label: 'Pincode', placeholder: 'Any pincode' })
    expect(byName(regionFields(ORDER_FIELDS, DE), 'awb')!.label).toBe('Tracking number')

    // Every list with such hints: none keeps an Indian word abroad, and India's stay as written.
    const lists: FilterField[][] = [ORDER_FIELDS, LEDGER_FIELDS, AUDIT_FIELDS, AGENT_LOG_FIELDS, QUOTATION_FIELDS]
    const hints = (region: StoreRegion) => lists.flatMap(fields => regionFields(fields, region).map(f => f.placeholder ?? ''))
    expect(hints(DE).filter(h => /pin ?code|gstin|\bmrp\b|\bawb\b/i.test(h))).toEqual([])
    expect(hints(INDIA_REGION)).toEqual(lists.flatMap(fields => fields.map(f => f.placeholder ?? '')))
  })

  it('names the value of the stock as its page and its export do', () => {
    const value = (region: StoreRegion) => regionFields(VALUATION_FIELDS, region).find(f => f.key === 'value')!.label
    expect(value(INDIA_REGION)).toBe('Stock value (ex-GST)')
    expect(value(DE)).toBe('Stock value at price')
    expect(value({ ...DE, taxRegime: 'simple', pricesIncludeTax: true })).toBe('Stock value at price (excl. tax)')
  })

  it('knows the words of a label inside a hint, whatever their case', () => {
    expect(['Any gstin', 'Any mrp', 'Any awb', 'Any awb number', 'Any pin code'].map(h => regionPlaceholder(h, DE))).toEqual([
      'Any tax ID',
      'Any list price',
      'Any tracking number',
      'Any tracking number',
      'Any postal code',
    ])
    expect(regionPlaceholder('Pin a note, or enter a PIN', DE)).toBe('Pin a note, or enter a postal code')
  })

  it('gives the same result when run twice', () => {
    const once = regionFields(FIELDS, DE)
    expect(regionFields(once, DE)).toEqual(once)
  })

  it('signs the invoice, purchase-order and quotation totals in the store currency', () => {
    const lists = [[INVOICE_FIELDS, 'Invoice total'], [PO_FIELDS, 'PO total'], [QUOTATION_FIELDS, 'Quote total']] as [FilterField[], string][]
    for (const [fields, label] of lists) {
      const unit = (region: StoreRegion) => regionFields(fields, region).find(f => f.label === label)?.unit
      expect(unit(DE)).toBe('€')
      expect(unit(INDIA_REGION)).toBe('₹')
    }
  })
})

describe('priceUnits', () => {
  it('turns ranges written in rupees into money ranges and leaves the rest', () => {
    const out = priceUnits([
      { name: ['price_min', 'price_max'], label: 'Price Range', type: 'range', unit: '₹' },
      { name: ['discount_min', 'discount_max'], label: 'Discount (%)', type: 'range' },
    ] as FilterField[])
    expect(out.map(f => f.unit)).toEqual([MONEY_UNIT, undefined])
  })
})

describe('regionPlaceholder', () => {
  it('keeps an Indian hint and words a tax number as a tax ID abroad', () => {
    expect(regionPlaceholder('Name, GSTIN, phone', INDIA_REGION)).toBe('Name, GSTIN, phone')
    expect(regionPlaceholder('Name, GSTIN, phone', DE)).toBe('Name, tax ID, phone')
    expect(regionPlaceholder('Search by GST number', DE)).toBe('Search by tax ID number')
  })
})
