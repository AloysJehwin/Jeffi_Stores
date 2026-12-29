import { STORE_SOCIAL_LABELS, STORE_SOCIAL_NETWORKS, cleanSocials, socialUrl, whatsappDigits, type StoreSocialNetwork } from '@/lib/catalog/store-socials'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'
import { isE164, postcodeIssue, regionName } from '@controller/lib/kyb/intl'
import { isValidPhone } from '../_ui/phone'
import type { Say } from './kyb'
import { addressText } from './kyb-intl'

// The Store step's site details: what the generated site shows (tagline, story, contacts, social links). The draft
// keeps them as typed; submit sends them cleaned. `country` is the store's outside India only: left out, India's rules.

export interface StoreContact {
  phone: string
  whatsapp: string
  /** WhatsApp on the store phone. */
  whatsappSame: boolean
  /** News and tips from us on that WhatsApp number; stays on the owner, never part of the store. */
  whatsappNews: boolean
  email: string
  address: string
  city: string
  state: string
  pincode: string
}

export interface StoreDetails {
  tagline: string
  about: string
  contact: StoreContact
  /** As typed: a handle or a link. */
  socials: Partial<Record<StoreSocialNetwork, string>>
}

export const TAGLINE_MAX = 120
export const ABOUT_MAX = 600
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** From a draft; the email starts as the owner's sign-in email. */
export function initialStoreDetails(init: Record<string, any>, ownerEmail: string): StoreDetails {
  const c = (init.contact && typeof init.contact === 'object' ? init.contact : {}) as Record<string, unknown>
  const s = (init.socials && typeof init.socials === 'object' ? init.socials : {}) as Record<string, unknown>
  return {
    tagline: str(init.tagline),
    about: str(init.about),
    contact: {
      phone: str(c.phone),
      whatsapp: str(c.whatsapp),
      whatsappSame: typeof c.whatsappSame === 'boolean' ? c.whatsappSame : true,
      whatsappNews: c.whatsappNews === true,
      email: typeof c.email === 'string' ? c.email : ownerEmail,
      address: str(c.address),
      city: str(c.city),
      state: str(c.state),
      pincode: str(c.pincode),
    },
    socials: Object.fromEntries(STORE_SOCIAL_NETWORKS.map(n => [n, str(s[n])]).filter(([, v]) => v)),
  }
}

const abroad = (country?: string | null): country is string => !!country && country !== HOME_COUNTRY

/** A number that can be a mobile, so WhatsApp can reach it. */
export const takesWhatsapp = (phone: string) => isValidPhone(phone) && whatsappDigits(phone) !== null

/** Outside India a store phone that can't be a mobile (a landline) gets no WhatsApp link. */
export const whatsappOf = (c: StoreContact, country?: string | null) => {
  const wa = c.whatsappSame ? c.phone : c.whatsapp
  return abroad(country) && c.whatsappSame && !takesWhatsapp(wa) ? '' : wa
}

// i18n-keys: controller.ecom.onboard.checks.*
const word = (say: Say | undefined, key: string, english: string, values?: Record<string, string>) =>
  say ? say(`onboard.checks.${key}`, values) : english

/** The first thing to fix, in the order the step shows them; null when the details are complete. */
export function storeDetailsProblem(d: StoreDetails, say?: Say, country?: string | null): string | null {
  const c = d.contact
  if (!c.phone) return word(say, 'storePhoneMissing', 'Add your business phone number.')
  // Abroad a landline is a business phone too: any number with its country code.
  if (abroad(country) ? !isE164(c.phone) : !isValidPhone(c.phone)) return word(say, 'storePhone', 'Check the store phone number.')
  const wa = whatsappOf(c, country)
  if (wa && (!isValidPhone(wa) || whatsappDigits(wa) === null)) return word(say, 'whatsapp', 'Check the WhatsApp number.')
  if (!c.email.trim()) return word(say, 'storeEmailMissing', 'Add an email customers can write to.')
  if (!EMAIL.test(c.email.trim())) return word(say, 'storeEmail', 'Check the store email.')
  if (abroad(country)) {
    const postcode = c.pincode.trim() ? postcodeIssue(country, c.pincode) : null
    if (postcode) return addressText(country, postcode, say)
  } else if (c.pincode && !/^\d{6}$/.test(c.pincode)) return word(say, 'storePin', 'The PIN code must be 6 digits.')
  for (const n of STORE_SOCIAL_NETWORKS)
    if (socialUrl(n, d.socials[n]) === null) {
      const network = STORE_SOCIAL_LABELS[n]
      return word(say, 'social', `Check the ${network} link or handle.`, { network })
    }
  return null
}

/** What submit sends: trimmed, WhatsApp resolved, socials as links; abroad the region's name and the postcode in capitals. */
export function storeDetailsPayload(d: StoreDetails, country?: string | null) {
  const c = d.contact
  const t = (v: string) => v.trim() || undefined
  return {
    tagline: t(d.tagline.slice(0, TAGLINE_MAX)),
    about: t(d.about.slice(0, ABOUT_MAX)),
    contact: {
      phone: t(c.phone),
      whatsapp: t(whatsappOf(c, country)),
      email: t(c.email),
      address: t(c.address),
      city: t(c.city),
      state: t(abroad(country) ? regionName(country, c.state) : c.state),
      pincode: t(abroad(country) ? c.pincode.toUpperCase() : c.pincode),
    },
    socials: cleanSocials(d.socials),
  }
}
