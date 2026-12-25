import { intlTag } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { DomainContact } from '@controller/lib/domains/providers/types'
import type { SearchResult } from '@controller/lib/domains/orders'
import type { OwnerOrderView } from '@controller/lib/domains/owner-api'
import { ContactSchema } from '@controller/lib/domains/contact'
import { postcodeIssue, regionIssue } from '@controller/lib/kyb/intl'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'
import type { Say } from '../onboard/kyb'
import { addressText } from '../onboard/kyb-intl'

export type { DomainContact, SearchResult, OwnerOrderView }

export const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })
export const fmtDate = (iso: string, locale: string, timeZone: string) =>
  new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone })

export const EMPTY_CONTACT: DomainContact = {
  contactType: 'PERSON',
  firstName: '',
  lastName: '',
  organizationName: '',
  email: '',
  phoneNumber: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  zipCode: '',
  countryCode: 'IN',
}

/** What the server will refuse; checked before submit so the owner sees it next to the form. A key under controller.ecom. */
// i18n-keys: controller.ecom.domains.contactProblem.*
export function contactProblem(c: DomainContact) {
  if (!c.firstName.trim() || !c.lastName.trim()) return 'domains.contactProblem.name'
  if (c.contactType === 'COMPANY' && !c.organizationName?.trim()) return 'domains.contactProblem.businessName'
  if (!/^\S+@\S+\.\S+$/.test(c.email.trim())) return 'domains.contactProblem.email'
  if (c.phoneNumber.replace(/\D/g, '').length < 10) return 'domains.contactProblem.phone'
  if (!c.addressLine1.trim() || !c.city.trim() || !c.state.trim()) return 'domains.contactProblem.address'
  if (!/^[A-Za-z0-9 -]{3,12}$/.test(c.zipCode.trim())) return 'domains.contactProblem.pin'
  return null
}

// A refused field's text, under controller.ecom.domains.contactProblem; the state and postcode say the country's words.
const FIELD_PROBLEM: Record<string, string> = {
  contactType: 'name',
  firstName: 'name',
  lastName: 'name',
  organizationName: 'businessName',
  email: 'email',
  phoneNumber: 'phoneCode',
  addressLine1: 'addressCity',
  addressLine2: 'addressCity',
  city: 'addressCity',
  countryCode: 'country',
}

/**
 * contactProblem as text. For a store outside India the server's own check (lib/domains/contact.ts) in whatever country
 * the contact is, so a contact the registrar would refuse never sinks an application.
 */
// i18n-keys: controller.ecom.domains.contactProblem.*
export function contactText(c: DomainContact, say: Say, storeCountry?: string | null): string | null {
  if (!storeCountry || storeCountry === HOME_COUNTRY) {
    const key = contactProblem(c)
    return key ? say(key) : null
  }
  const r = ContactSchema.safeParse(c)
  if (r.success) return null
  const field = String(r.error.issues[0]?.path[0] ?? '')
  const country = c.countryCode
  if (field === 'state') return addressText(country, regionIssue(country, c.state) ?? 'regionCheck', say)
  if (field === 'zipCode') return addressText(country, postcodeIssue(country, c.zipCode) ?? 'postcodeCheck', say)
  return say(`domains.contactProblem.${FIELD_PROBLEM[field] ?? 'addressCity'}`)
}
