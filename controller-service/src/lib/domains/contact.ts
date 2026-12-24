import { z } from 'zod'
import { isCountryCode } from '@/lib/shared/address-formats'
import { splitPhone } from '@/lib/shared/phone'
import { addressProblem, postcodeIssue, regionIssue, regionName } from '@controller/lib/kyb/intl'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'
import type { DomainContact } from './providers/types'

// The registrant contact sent to Route 53 Domains (admin, registrant and tech; privacy protection hides it
// from WHOIS). The registry emails this address to confirm it. A contact in India is checked as it always was; one in
// any other country by that country's address format (lib/shared/address-formats.ts).

/** +CC.NUMBER, as Route 53 wants it. Accepts 10-digit Indian numbers with or without +91 / 91. */
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s()-]/g, '')
  const intl = s.match(/^\+(\d{1,3})\.(\d{4,15})$/)
  if (intl) return s
  const india = s.match(/^(?:\+?91)?0?(\d{10})$/)
  return india ? `+91.${india[1]}` : null
}

/** +CC.NUMBER from a number with its country code (E.164, or already +CC.NUMBER), the code read as lib/shared/phone.ts reads it. */
export function registryPhone(raw: string): string | null {
  const s = raw.replace(/[\s()-]/g, '')
  if (/^\+\d{1,3}\.\d{4,15}$/.test(s)) return s
  if (!/^\+[1-9]\d{7,14}$/.test(s)) return null
  // An unknown calling code leaves every digit national: no code, no number.
  const { national } = splitPhone(s)
  const code = s.slice(1, s.length - national.length)
  return code && national.length >= 4 ? `+${code}.${national}` : null
}

const text = (max: number) => z.string().trim().min(1).max(max)

const IndiaContact = z
  .object({
    contactType: z.enum(['PERSON', 'COMPANY']),
    firstName: text(60),
    lastName: text(60),
    organizationName: z.string().trim().max(120).optional(),
    email: z.string().trim().email().max(254),
    phoneNumber: z.string().trim().min(6).max(24),
    addressLine1: text(255),
    addressLine2: z.string().trim().max(255).optional(),
    city: text(60),
    state: text(60),
    zipCode: z.string().trim().regex(/^[A-Za-z0-9 -]{3,12}$/, 'Enter a valid PIN / ZIP code'),
    countryCode: z.string().trim().regex(/^[A-Z]{2}$/).default('IN'),
  })
  .transform((c, ctx) => {
    const phone = normalizePhone(c.phoneNumber)
    if (!phone) ctx.addIssue({ code: 'custom', path: ['phoneNumber'], message: 'Enter the phone as +91.9876543210' })
    if (c.contactType === 'COMPANY' && !c.organizationName) ctx.addIssue({ code: 'custom', path: ['organizationName'], message: 'Enter the business name' })
    return { ...c, phoneNumber: phone ?? c.phoneNumber, organizationName: c.contactType === 'COMPANY' ? c.organizationName : undefined } as DomainContact
  })

const AbroadContact = z
  .object({
    contactType: z.enum(['PERSON', 'COMPANY']),
    firstName: text(60),
    lastName: text(60),
    organizationName: z.string().trim().max(120).optional(),
    email: z.string().trim().email().max(254),
    phoneNumber: z.string().trim().min(6).max(24),
    addressLine1: text(255),
    addressLine2: z.string().trim().max(255).optional(),
    city: text(60),
    state: z.string().trim().max(64).default(''),
    zipCode: z.string().trim().max(20).default(''),
    countryCode: z.string().trim().toUpperCase().refine(isCountryCode, 'Pick the country'),
  })
  .transform((c, ctx) => {
    const phone = registryPhone(c.phoneNumber)
    if (!phone) ctx.addIssue({ code: 'custom', path: ['phoneNumber'], message: 'Enter the phone number with its country code' })
    if (c.contactType === 'COMPANY' && !c.organizationName) ctx.addIssue({ code: 'custom', path: ['organizationName'], message: 'Enter the business name' })
    // The state only where the country's addresses have one; the postcode as the country writes it.
    const region = regionIssue(c.countryCode, c.state)
    if (region) ctx.addIssue({ code: 'custom', path: ['state'], message: addressProblem(c.countryCode, region) })
    const postcode = postcodeIssue(c.countryCode, c.zipCode)
    if (postcode) ctx.addIssue({ code: 'custom', path: ['zipCode'], message: addressProblem(c.countryCode, postcode) })
    return {
      ...c,
      phoneNumber: phone ?? c.phoneNumber,
      state: regionName(c.countryCode, c.state),
      zipCode: c.zipCode.toUpperCase(),
      organizationName: c.contactType === 'COMPANY' ? c.organizationName : undefined,
    } as DomainContact
  })

const abroadCountry = (v: unknown) => {
  const code = v && typeof v === 'object' ? (v as { countryCode?: unknown }).countryCode : undefined
  return typeof code === 'string' && !!code.trim() && code.trim().toUpperCase() !== HOME_COUNTRY
}

/** The registrant contact: India's as it always was (no country is India), any other country's by its own rules. */
export const ContactSchema = z.unknown().transform((v, ctx): DomainContact => {
  const r = abroadCountry(v) ? AbroadContact.safeParse(v) : IndiaContact.safeParse(v)
  if (r.success) return r.data
  for (const issue of r.error.issues) ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message })
  return z.NEVER
})

export const firstIssue = (e: z.ZodError) => {
  const i = e.issues[0]
  return i ? `${i.path.join('.') ? `${i.path.join('.')}: ` : ''}${i.message}` : 'Check the contact details'
}

/** Prefill from what onboarding collected: owner, KYC and the pickup warehouse. */
export function defaultContact(src: {
  ownerName?: string | null
  email: string
  mobile?: string | null
  businessName?: string | null
  businessType?: string | null
  businessAddress?: string | null
  warehouse?: { sellerAddress?: string; originPincode?: string } | null
  /** A store outside India: its country, and an address in parts (the pickup address or the business's). */
  country?: string | null
  address?: { line: string; city: string; region: string; postcode: string } | null
}): Partial<DomainContact> {
  const [firstName, ...rest] = (src.ownerName ?? '').trim().split(/\s+/)
  const company = !!src.businessType && src.businessType !== 'proprietor' && !!src.businessName
  const who = {
    contactType: company ? 'COMPANY' : 'PERSON',
    firstName: firstName || '',
    lastName: rest.join(' '),
    organizationName: company ? src.businessName ?? '' : '',
    email: src.email,
  } as const
  const country = src.country?.trim().toUpperCase()
  if (country && country !== HOME_COUNTRY) {
    const a = src.address
    // The mobile stays E.164 here: ContactSchema turns it into +CC.NUMBER.
    return {
      ...who,
      phoneNumber: src.mobile ?? '',
      addressLine1: (a?.line || src.businessAddress || '').slice(0, 255),
      city: a?.city ?? '',
      state: a ? regionName(country, a.region) : '',
      zipCode: a?.postcode.toUpperCase() ?? '',
      countryCode: country,
    }
  }
  return {
    ...who,
    phoneNumber: src.mobile ? normalizePhone(src.mobile) ?? src.mobile : '',
    addressLine1: (src.warehouse?.sellerAddress || src.businessAddress || '').slice(0, 255),
    city: '',
    state: '',
    zipCode: src.warehouse?.originPincode ?? '',
    countryCode: 'IN',
  }
}
