// The made-up stores on the box, both on the one platform beside them: the Indian one is always up, the German one only
// while it is tested (`test-store abroad`). SLUG says which one a script works on, ABROAD_SLUG names the second.
import type { SignupRegion } from '@controller/lib/catalog/onboard-schema'
import type { DefaultWarehouse } from '@controller/lib/provisioning/seed-warehouse'
import type { saveKyc } from '@/lib/tenant-registry'

export interface TestStore {
  name: string
  owner: { email: string; name: string }
  /** Absent for India, whose defaults every column has. */
  region?: SignupRegion
  warehouse: DefaultWarehouse
  business: Parameters<typeof saveKyc>[2]
}

const CATEGORY = process.env.SEED_PROFILE || 'Electronics & Gadgets'
const PROFILE = { tagline: 'Everything here is made up', about: 'A store for trying changes before they go live.' }

const india = (): TestStore => {
  const owner = { email: process.env.OWNER_EMAIL || 'owner@example.com', name: 'Test Owner' }
  return {
    name: 'Test Store',
    owner,
    warehouse: { name: 'Test warehouse', pincode: '560001', address: '1 Test Street, Bengaluru, Karnataka', phone: '9000000000', contactName: 'Test Owner' },
    business: {
      gst_number: '29AAAPA1234A1ZP', pan: 'AAAPA1234A', business_name: 'Test Store Trading', business_type: 'proprietor',
      business_address: '1 Test Street, Bengaluru, Karnataka 560001', product_categories: CATEGORY, mobile: '9000000000', legals_accepted: true,
      warehouse: { originPincode: '560001', pickupLocation: 'Test warehouse', sellerName: 'Test Store', sellerAddress: '1 Test Street, Bengaluru, Karnataka', sellerPhone: '9000000000' },
      store_profile: { ...PROFILE, phone: '9000000000', email: owner.email, address: '1 Test Street', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    },
  }
}

// As a sign-up from outside India saves it (onboard/submit/_abroad.ts): the tax ID in pan, no GST, no Indian courier.
const germany = (): TestStore => {
  const owner = { email: 'owner-de@example.com', name: 'Test Owner' }
  const phone = '+493023125000' // one of the numbers Germany keeps for films
  return {
    name: 'Test Store Berlin',
    owner,
    region: { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin' },
    warehouse: { name: 'Test warehouse', pincode: '10115', address: 'Teststrasse 1, Berlin', phone, contactName: 'Test Owner', country: 'Germany' },
    business: {
      gst_number: null, pan: 'DE123456789', business_name: 'Test Store Berlin GmbH', business_type: null,
      business_address: 'Teststrasse 1, 10115 Berlin, Germany', product_categories: CATEGORY, mobile: phone, legals_accepted: true,
      warehouse: { originPincode: '10115', pickupLocation: 'Test warehouse', sellerName: 'Test Store Berlin', sellerAddress: 'Teststrasse 1, Berlin', sellerPhone: phone },
      store_profile: { ...PROFILE, phone, email: owner.email, address: 'Teststrasse 1', city: 'Berlin', pincode: '10115' },
    },
  }
}

export const isAbroad = (slug: string): boolean => slug === process.env.ABROAD_SLUG
export const testStore = (slug: string): TestStore => (isAbroad(slug) ? germany() : india())
