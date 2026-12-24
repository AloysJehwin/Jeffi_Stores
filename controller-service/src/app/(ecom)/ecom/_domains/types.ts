import { intlTag } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { DomainContact } from '@controller/lib/domains/providers/types'
import type { SearchResult } from '@controller/lib/domains/orders'
import type { OwnerOrderView } from '@controller/lib/domains/owner-api'

export type { DomainContact, SearchResult, OwnerOrderView }

export const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })
export const fmtDate = (iso: string, locale = 'en') => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' })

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
