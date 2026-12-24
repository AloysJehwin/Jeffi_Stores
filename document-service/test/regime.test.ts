import { describe, it, expect } from 'vitest'
import type { RenderDocumentRequest } from '@jeffi/api-contracts'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@jeffi/i18n'
import { documentGst, withRegionDefaults } from '../src/regime'
import { sampleRequest } from '../src/designs/sample'

const DE: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

describe('documentGst', () => {
  it('prints Indian GST only for a seller in India under in_gst', () => {
    expect(documentGst({ seller: {} })).toBe(true)
    expect(documentGst({ seller: { country: 'IN' }, tax_regime: 'in_gst' })).toBe(true)
    expect(documentGst({ seller: { country: 'DE' } })).toBe(false)
    expect(documentGst({ seller: { country: 'DE' }, tax_regime: 'in_gst' })).toBe(false)
    expect(documentGst({ seller: { country: 'IN' }, tax_regime: 'none' })).toBe(false)
    expect(documentGst({ seller: { country: 'IN' }, tax_regime: 'simple' })).toBe(false)
  })
})

describe('withRegionDefaults', () => {
  const req = sampleRequest('invoice')

  it("puts the seller in the tenant's country, under the tenant's regime", () => {
    const india = withRegionDefaults(req, INDIA_REGION)
    expect(india).toMatchObject({ seller: { name: req.seller.name, country: 'IN' }, tax_regime: 'in_gst' })
    expect(documentGst(india)).toBe(true)
    const de = withRegionDefaults(req, DE)
    expect(de).toMatchObject({ seller: { country: 'DE' }, tax_regime: 'none' })
    expect(documentGst(de)).toBe(false)
    expect(req.seller.country).toBeUndefined()
    expect(req.tax_regime).toBeUndefined()
  })

  it('keeps what the request says, and gives a seller outside the tenant country no tenant regime', () => {
    const asked = { ...req, seller: { ...req.seller, country: 'IN' }, tax_regime: 'in_gst' } as RenderDocumentRequest
    expect(withRegionDefaults(asked, DE)).toMatchObject({ seller: { country: 'IN' }, tax_regime: 'in_gst' })
    const fromIndia = withRegionDefaults({ ...req, seller: { ...req.seller, country: 'IN' } }, DE)
    expect('tax_regime' in fromIndia).toBe(false)
    expect(documentGst(fromIndia)).toBe(true)
    const fromFrance = withRegionDefaults({ ...req, seller: { ...req.seller, country: 'FR' } }, INDIA_REGION)
    expect('tax_regime' in fromFrance).toBe(false)
    expect(documentGst(fromFrance)).toBe(false)
  })

  it("prices a request that names no currency in the tenant's, and keeps one it names", () => {
    const bare: RenderDocumentRequest = { ...req, currency: undefined }
    expect(withRegionDefaults(bare, INDIA_REGION).currency).toBe('INR')
    expect(withRegionDefaults(bare, DE).currency).toBe('EUR')
    expect(withRegionDefaults({ ...req, currency: 'USD' }, DE).currency).toBe('USD')
    expect(bare.currency).toBeUndefined()
  })
})
