import { isIndiaStore } from '@/lib/region/country-policy'

// Which seller agreement a store accepts. No policy text here, so the onboarding wizard can import it.

export const MERCHANT_AGREEMENT = 'merchant-agreement'
export const MERCHANT_AGREEMENT_INTL = 'merchant-agreement-international'

/** India, or a missing or unknown country, accepts the Indian agreement; any other country the international one. */
export function merchantAgreementSlug(country?: string | null): string {
  return isIndiaStore({ country: country ?? '' }) ? MERCHANT_AGREEMENT : MERCHANT_AGREEMENT_INTL
}
