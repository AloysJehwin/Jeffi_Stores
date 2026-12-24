import { describe, it, expect } from 'vitest'
import { initialStoreDetails, storeDetailsPayload, storeDetailsProblem, whatsappOf } from '@controller/app/(ecom)/ecom/onboard/store-details'

const details = (contact: Record<string, unknown>) => initialStoreDetails({ contact }, 'owner@shop.test')

describe('the Store step outside India', () => {
  it('takes a German landline and postcode, and gives the landline no WhatsApp link', () => {
    const d = details({ phone: '+49891234567', city: 'Berlin', pincode: '10115' })
    expect(storeDetailsProblem(d, undefined, 'DE')).toBeNull()
    expect(whatsappOf(d.contact, 'DE')).toBe('')
    expect(storeDetailsPayload(d, 'DE').contact).toMatchObject({ phone: '+49891234567', whatsapp: undefined, pincode: '10115' })
    expect(storeDetailsProblem(details({ phone: '+49891234567', pincode: '1011' }), undefined, 'DE')).toBe('Check the postcode, like 10115.')
    expect(storeDetailsProblem(details({ phone: '+49 89' }), undefined, 'DE')).toBe('Check the store phone number.')
  })

  it('keeps a German mobile on WhatsApp', () => {
    expect(whatsappOf(details({ phone: '+4915112345678' }).contact, 'DE')).toBe('+4915112345678')
  })

  it("sends the region's name and the postcode in capitals", () => {
    expect(storeDetailsPayload(details({ phone: '+12025550123', state: 'CA', pincode: '94105' }), 'US').contact).toMatchObject({ state: 'California', pincode: '94105' })
    expect(storeDetailsPayload(details({ phone: '+442079460000', pincode: 'sw1a 1aa' }), 'GB').contact.pincode).toBe('SW1A 1AA')
  })
})

describe('the Store step in India', () => {
  it('still wants a mobile and a six-digit PIN code', () => {
    expect(storeDetailsProblem(details({ phone: '+919876543210', pincode: '10115' }))).toBe('The PIN code must be 6 digits.')
    expect(storeDetailsProblem(details({ phone: '+919876543210', pincode: '560001' }), undefined, 'IN')).toBeNull()
    expect(storeDetailsProblem(details({ phone: '+49891234567' }))).toBe('Check the store phone number.')
    const d = details({ phone: '+919876543210', state: 'Karnataka', pincode: '560001' })
    expect(whatsappOf(d.contact)).toBe('+919876543210')
    expect(storeDetailsPayload(d, 'IN').contact).toMatchObject({ whatsapp: '+919876543210', state: 'Karnataka', pincode: '560001' })
  })
})
