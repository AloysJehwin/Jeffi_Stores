import { describe, it, expect } from 'vitest'
import {
  blankDocumentAddon,
  documentAddonError,
  documentAddonTax,
  documentAddonUnitPrice,
  gstSlabsWith,
  normaliseDocumentAddon,
  principalTax,
} from '@/lib/documents/addons-shared'

describe('principalTax', () => {
  it('takes the highest rate among product lines, ignoring custom lines', () => {
    expect(
      principalTax([
        { product_id: 'a', gst_rate: 5, hsn_code: '1111' },
        { product_id: null, gst_rate: 28, hsn_code: '9999' },
        { product_id: 'b', gst_rate: '18', hsn_code: ' 2222 ' },
      ])
    ).toEqual({ gst_rate: 18, hsn_code: '2222' })
  })

  it('keeps the first line on a tie and returns null with no goods', () => {
    expect(principalTax([{ product_id: 'a', gst_rate: 18, hsn_code: '1' }, { product_id: 'b', gst_rate: 18, hsn_code: '2' }])?.hsn_code).toBe('1')
    expect(principalTax([{ product_id: null, gst_rate: 18 }])).toBeNull()
    expect(principalTax([])).toBeNull()
  })
})

describe('documentAddonTax', () => {
  const items = { tax_mode: 'items' as const, gst_rate: 18, sac_code: '9987' }

  it('items mode follows the goods', () => {
    expect(documentAddonTax(items, [{ product_id: 'a', gst_rate: 12, hsn_code: '8467' }])).toEqual({ gst_rate: 12, hsn_code: '8467', followsItems: true })
  })

  it('items mode with no goods falls back to its own SAC and rate', () => {
    expect(documentAddonTax(items, [])).toEqual({ gst_rate: 18, hsn_code: '9987', followsItems: false })
  })

  it('own mode ignores the goods', () => {
    expect(documentAddonTax({ ...items, tax_mode: 'own', gst_rate: 5 }, [{ product_id: 'a', gst_rate: 28, hsn_code: '8467' }])).toEqual({
      gst_rate: 5,
      hsn_code: '9987',
      followsItems: false,
    })
  })
})

describe('documentAddonUnitPrice', () => {
  it('grosses up only an ex-GST price on a GST document', () => {
    expect(documentAddonUnitPrice({ price: 100, price_includes_gst: false }, 18, true)).toBe(118)
    expect(documentAddonUnitPrice({ price: 100, price_includes_gst: true }, 18, true)).toBe(100)
    expect(documentAddonUnitPrice({ price: 100, price_includes_gst: false }, 18, false)).toBe(100)
  })
})

describe('normaliseDocumentAddon', () => {
  it('coerces types, trims, uppercases the unit and drops unknown fields', () => {
    const a = normaliseDocumentAddon({ name: ' Pack ', price: '50.5', gst_rate: '12', unit: ' job ', tax_mode: 'own', sac_code: ' 9985 ', description: ' ', is_active: false, sort_order: '3.7', junk: 1 })
    expect(a).toEqual({ name: 'Pack', description: null, sac_code: '9985', gst_rate: 12, tax_mode: 'own', price: 50.5, price_includes_gst: true, unit: 'JOB', is_active: false, sort_order: 3 })
  })

  it('defaults a non-object body', () => {
    expect(normaliseDocumentAddon(null)).toEqual({ ...blankDocumentAddon(), sac_code: null })
    expect(normaliseDocumentAddon({ tax_mode: 'weird' }).tax_mode).toBe('items')
  })

  it('gives a service without a unit NOS in India and UNIT elsewhere', () => {
    expect(blankDocumentAddon().unit).toBe('NOS')
    expect(blankDocumentAddon(false).unit).toBe('UNIT')
    expect(normaliseDocumentAddon({ name: 'Montage' }).unit).toBe('NOS')
    expect(normaliseDocumentAddon({ name: 'Montage' }, false).unit).toBe('UNIT')
    expect(normaliseDocumentAddon({ name: 'Montage', unit: 'hr' }, false).unit).toBe('HR')
  })
})

describe('documentAddonError', () => {
  const ok = { ...blankDocumentAddon(), name: 'Packing' }

  it('accepts a valid add-on', () => {
    expect(documentAddonError(ok)).toBeNull()
  })

  it('reports the first problem as a key', () => {
    expect(documentAddonError({ ...ok, name: '' })).toBe('nameRequired')
    expect(documentAddonError({ ...ok, name: 'x'.repeat(121) })).toBe('nameTooLong')
    expect(documentAddonError({ ...ok, price: -1 })).toBe('price')
    expect(documentAddonError({ ...ok, price: NaN })).toBe('price')
    expect(documentAddonError({ ...ok, gst_rate: 41 })).toBe('gstRate')
    expect(documentAddonError({ ...ok, sac_code: '12' })).toBe('sacCode')
    expect(documentAddonError({ ...ok, tax_mode: 'own', sac_code: null })).toBe('sacRequired')
    expect(documentAddonError({ ...ok, unit: '' })).toBe('unit')
    expect(documentAddonError({ ...ok, unit: 'ABCDEFGHIJK' })).toBe('unit')
  })
})

describe('gstSlabsWith', () => {
  it('adds a stored off-slab rate in order and leaves a slab alone', () => {
    const base = gstSlabsWith(18)
    expect(gstSlabsWith(18)).toEqual(base)
    const withOdd = gstSlabsWith(7)
    expect(withOdd).toContain(7)
    expect(withOdd).toEqual([...withOdd].sort((a, b) => a - b))
    expect(gstSlabsWith(NaN)).toEqual(base)
  })
})
