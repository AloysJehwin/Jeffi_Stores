import { describe, it, expect } from 'vitest'
import { DESIGNS, renderDocument, resolveDesign } from '../src/designs/index.js'
import { sampleRequest } from '../src/designs/sample.js'
import { computeTotals } from '../src/totals.js'

const TYPES = ['invoice', 'quotation', 'receipt', 'packing_slip', 'label', 'purchase_order'] as const

describe('document designs', () => {
  it('legacy layout keys resolve', () => {
    expect(resolveDesign('classic')?.design.key).toBe('ledger')
    expect(resolveDesign('thermal-80mm')?.thermal).toBe(true)
    expect(resolveDesign(undefined)?.design.key).toBe('aurora')
    expect(resolveDesign('nope')).toBeNull()
  })

  it('every design renders every type', async () => {
    for (const d of DESIGNS) for (const type of TYPES) {
      const req = sampleRequest(type)
      const pdf = await renderDocument(d.key, type, req, computeTotals(req), 'INV/1', 'https://x.test/d/abc', { accent: '#112233', font: 'editorial' })
      expect(pdf.subarray(0, 4).toString(), `${d.key}/${type}`).toBe('%PDF')
    }
  }, 60_000)

  it('every design renders a EUR invoice and packing slip under no tax regime, and the thermal receipt too', async () => {
    const abroad = (type: 'invoice' | 'packing_slip' | 'receipt') => ({
      ...sampleRequest(type), currency: 'EUR', tax_regime: 'none' as const, ship_to: undefined,
      seller: { name: 'Nova GmbH', address: 'Hauptstraße 5', city: 'Berlin', pincode: '10115', country: 'DE' },
      buyer: { name: 'Anna Martin', city: 'Paris', pincode: '75001', country: 'FR' },
    })
    for (const d of DESIGNS) for (const type of ['invoice', 'packing_slip'] as const) {
      const req = abroad(type)
      const pdf = await renderDocument(d.key, type, req, computeTotals(req), 'INV/2026/1', 'https://x.test/d/abc', {}, 'Europe/Berlin')
      expect(pdf.subarray(0, 4).toString(), `${d.key}/${type}`).toBe('%PDF')
    }
    const receipt = abroad('receipt')
    const pdf = await renderDocument('thermal-80mm', 'receipt', receipt, computeTotals(receipt), 'RCT/2026/1', 'https://x.test/d/abc', {}, 'Europe/Berlin')
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  }, 60_000)
})
