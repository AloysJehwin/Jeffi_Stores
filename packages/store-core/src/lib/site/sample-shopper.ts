import { addressFormat, countryNameFor } from '@/lib/shared/address-formats'
import { samplePhone } from '@/lib/shared/phone'
import { localityLine } from './address-lines'

export interface SampleShopper {
  name: string
  initials: string
  email: string
  phone: string
  address: string[]
}

/** The made-up shopper a design preview shows in a store outside India: at home in the store's country, in no real town. */
export function sampleShopper(country: string): SampleShopper {
  const { regions, postcode } = addressFormat(country)
  return {
    name: 'Alex Morgan',
    initials: 'AM',
    email: 'alex.morgan@example.com',
    phone: samplePhone(country),
    address: [
      '12 Sample Street',
      localityLine({ city: 'Sample Town', state: regions?.[0]?.name, postal_code: postcode?.example, country_code: country }),
      countryNameFor(country),
    ],
  }
}
