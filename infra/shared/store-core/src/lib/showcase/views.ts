import { stars } from '../site/data/format'
import { phoneLinks } from './phone'
import { isEuropeanStore } from '../legals/europe'
import { pictureCredits, type StockCredit } from '@/lib/ai/stock-credits'
import type { ShowcaseBusiness, ShowcaseContent, ShowcasePagePicture, SocialNetwork } from './types'

// What the Showcase parts bind (lib/site/code/parts/showcase.tsx): the business and its content as flat, render-ready
// views. Every link is built here (tel:, mailto:, wa.me, a map search), so a page never types contact details.

export const SOCIAL_NETWORK_LABELS: Record<SocialNetwork, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  x: 'X',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
}

export interface BusinessView {
  name: string
  tagline: string
  profession: string
  about: string
  logo: string | null
  /** The name's first letter, for a mark when there is no logo. */
  initial: string
  phone: string
  phoneUrl: string
  whatsapp: string
  whatsappUrl: string
  email: string
  emailUrl: string
  address: string
  city: string
  state: string
  pincode: string
  /** "City, State". */
  location: string
  /** The address, city, state and PIN on one line. */
  fullAddress: string
  hours: string
  mapUrl: string
  /** The page can show the place on a map (the BusinessMap part). */
  hasMap: boolean
  socials: { network: SocialNetwork; href: string; label: string }[]
  year: number
  /** Only the details the business gave, as rows: none is ever a stand-in for a missing one. */
  facts: FactView[]
}

export interface FactView {
  key: 'hours' | 'address' | 'phone' | 'whatsapp' | 'email'
  label: string
  value: string
  /** tel:, wa.me, mailto: or a map link; empty for the hours. */
  href: string
  icon: 'clock' | 'map-pin' | 'phone' | 'message-circle' | 'mail'
}

/** A picture for the page (BusinessPicture): the owner's work photo, a mood picture made for the page, or none yet. */
export interface PictureView {
  kind: 'work' | 'mood' | 'none'
  image: string | null
  alt: string
}

export interface ServiceView {
  title: string
  description: string
  price: string
  image: string | null
  /** "01", "02"… */
  number: string
}

export interface WorkView {
  title: string
  description: string
  image: string
  link: string
  number: string
}

export interface TestimonialView {
  name: string
  quote: string
  rating: number | null
  stars: string
  source: string
  /** When it was written, as the review says it, or empty. */
  date: string
  avatar: string | null
  initial: string
  /** The name's initials: the first and last word's first letters (whole letters in any script). */
  initials: string
  /** 0–2: which of the theme's tints the initials' circle takes, the same for a name every time. */
  tone: number
}

export interface StatView {
  value: string
  label: string
}

export interface FaqView {
  question: string
  answer: string
}

const text = (v: unknown, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const https = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s<>"'`\\]+$/i.test(v.trim()) ? v.trim() : '')
const image = (v: unknown) => https(v) || (typeof v === 'string' && /^\/(?![/\\])[^\s<>"'`\\]*$/.test(v.trim()) ? v.trim() : '')
const num = (i: number) => String(i + 1).padStart(2, '0')
// encodeURIComponent leaves ' ( ) * ! alone; links with them are refused by the renderer.
const enc = (s: string) => encodeURIComponent(s).replace(/['()*!]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** A tel: link with the country code where it can be told (91XXXXXXXXXX dials as +91…); lib/showcase/phone.ts. */
export const phoneHref = (phone: string): string => phoneLinks(phone).tel

export const whatsappHref = (digits: string) => (/^\d{8,15}$/.test(digits) ? `https://wa.me/${digits}` : '')

export const emailHref = (email: string) => (/^[^\s@/<>"'`]+@[^\s@/<>"'`]+\.[^\s@/<>"'`]+$/.test(email) ? `mailto:${email}` : '')

export interface MapView {
  /** Google's map with the pin, for a frame. */
  embedUrl: string
  /** Directions to the place in Google Maps. */
  directionsUrl: string
  /** A site in Europe: the frame loads only once the visitor asks for it. */
  consent: boolean
}

/** The page's map: only the place read from the business's own map link (never a guess from the address). */
export function mapView(b: ShowcaseBusiness, country?: string | null): MapView | null {
  const p = b.mapPin
  const link = https(b.mapUrl)
  if (!p || !link || p.from !== link) return null
  const where = typeof p.lat === 'number' && typeof p.lng === 'number' ? `${p.lat},${p.lng}` : text(p.q, 200)
  if (!where) return null
  const hl = /^[a-z]{2}$/.test(b.language ?? '') ? `&hl=${b.language}` : ''
  return {
    embedUrl: `https://www.google.com/maps?q=${enc(where)}&z=16${hl}&output=embed`,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${enc(where)}`,
    consent: isEuropeanStore(country),
  }
}

export function businessView(b: ShowcaseBusiness): BusinessView {
  const name = text(b.name, 120) || 'Our business'
  const city = text(b.city, 80)
  const state = text(b.state, 80)
  const pincode = text(b.pincode, 10)
  const address = text(b.address, 300)
  const location = [city, state].filter(Boolean).join(', ')
  // An address that already names its city or state ("Whitefield, Bangalore") is not followed by it again.
  const named = (part: string) => !!part && new RegExp(`(^|[^\\p{L}])${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(address)
  const fullAddress = [address, named(city) ? '' : city, [named(state) ? '' : state, pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const phone = text(b.phone, 30)
  const whatsapp = text(b.whatsapp, 20).replace(/\D/g, '')
  const email = text(b.email, 200)
  const socials = (Object.keys(SOCIAL_NETWORK_LABELS) as SocialNetwork[])
    .map(network => ({ network, href: https(b.socials?.[network]), label: SOCIAL_NETWORK_LABELS[network] }))
    .filter(s => s.href)
  const hours = text(b.hours, 200)
  const mapUrl = https(b.mapUrl) || (fullAddress ? `https://www.google.com/maps/search/?api=1&query=${enc(`${name}, ${fullAddress}`)}` : '')
  const phoneUrl = phone ? phoneHref(phone) : ''
  const whatsappUrl = whatsappHref(whatsapp)
  const emailUrl = email ? emailHref(email) : ''
  const facts: FactView[] = [
    { key: 'hours' as const, label: 'Hours', value: hours, href: '', icon: 'clock' as const },
    { key: 'address' as const, label: 'Address', value: fullAddress, href: mapUrl, icon: 'map-pin' as const },
    { key: 'phone' as const, label: 'Phone', value: phoneUrl ? phone : '', href: phoneUrl, icon: 'phone' as const },
    { key: 'whatsapp' as const, label: 'WhatsApp', value: whatsappUrl ? `+${whatsapp}` : '', href: whatsappUrl, icon: 'message-circle' as const },
    { key: 'email' as const, label: 'Email', value: emailUrl ? email : '', href: emailUrl, icon: 'mail' as const },
  ].filter(f => f.value)
  return {
    name,
    tagline: text(b.tagline, 200),
    profession: text(b.profession, 120),
    about: text(b.about, 2000),
    logo: image(b.logo) || null,
    initial: name.charAt(0).toUpperCase(),
    phone,
    phoneUrl,
    whatsapp,
    whatsappUrl,
    email,
    emailUrl,
    address,
    city,
    state,
    pincode,
    location,
    fullAddress,
    hours,
    mapUrl,
    hasMap: !!mapView(b),
    socials,
    year: new Date().getFullYear(),
    facts,
  }
}

export const serviceViews = (c: ShowcaseContent): ServiceView[] =>
  (c.services ?? [])
    .filter(s => text(s?.title))
    .map((s, i) => ({ title: text(s.title, 120), description: text(s.description, 600), price: text(s.price, 60), image: image(s.image) || null, number: num(i) }))

export const workViews = (c: ShowcaseContent): WorkView[] =>
  (c.work ?? [])
    .filter(w => image(w?.image))
    .map((w, i) => ({ title: text(w.title, 120), description: text(w.description, 600), image: image(w.image), link: https(w.link), number: num(i) }))

const graphemes = (s: string): string[] => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment)
const firstLetter = (w = '') => graphemes(w.replace(/^[^\p{L}\p{N}]+/u, ''))[0] ?? ''

/** "Asha Raman" → "AR", "Ravi" → "R", "முருகன்" → "மு". */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w))
  return (words.length > 1 ? firstLetter(words[0]) + firstLetter(words[words.length - 1]) : firstLetter(words[0])).toUpperCase()
}

export const testimonialViews = (c: ShowcaseContent, minRating = 1): TestimonialView[] =>
  (c.reviews ?? [])
    .filter(r => !r?.hidden && text(r?.name) && text(r?.quote))
    .map(r => {
      const rating = typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5 ? Math.round(r.rating) : null
      const name = text(r.name, 80)
      const tone = [...name].reduce((h, ch) => h + (ch.codePointAt(0) ?? 0), 0) % 3
      return { name, quote: text(r.quote, 800), rating, stars: rating ? stars(rating) : '', source: text(r.source, 60), date: text(r.date, 40), avatar: image(r.avatar) || null, initial: name.charAt(0).toUpperCase(), initials: initialsOf(name), tone }
    })
    .filter(r => r.rating == null || r.rating >= minRating)

/** A number's key: the same number twice in the band ("15+" from the listing and from their words) shows once. */
export const statKey = (value: unknown) => text(value).replace(/\s+/g, '').toLowerCase()

export const statViews = (c: ShowcaseContent): StatView[] =>
  (c.stats ?? [])
    .filter((s, i, all) => text(s?.label) && text(s?.value) && all.findIndex(o => statKey(o?.value) === statKey(s.value)) === i)
    .map(s => ({ value: text(s.value, 30), label: text(s.label, 80) }))

export const faqViews = (c: ShowcaseContent): FaqView[] =>
  (c.faqs ?? []).filter(f => text(f?.q) && text(f?.a)).map(f => ({ question: text(f.q, 200), answer: text(f.a, 1500) }))

/** The page's pictures in the order BusinessPicture takes them: the owner's work photos, then the other pictures, with one chosen for a place (`at`) shown there. */
export function pictureViews(c: ShowcaseContent): PictureView[] {
  const mood = (p: ShowcasePagePicture): PictureView => ({ kind: 'mood', image: image(p.image), alt: text(p.alt, 120) })
  const given = (c.pictures ?? []).filter(p => image(p?.image))
  const work = workViews(c).map((w): PictureView => ({ kind: 'work', image: w.image, alt: w.title || 'Our work' }))
  const list = [...work, ...given.filter(p => p.at === undefined).map(mood)]
  for (const p of given) if (p.at !== undefined) {
    while (list.length < p.at) list.push({ kind: 'none', image: null, alt: '' })
    list[p.at] = mood(p)
  }
  return list
}

/** Picture `index` for the page, else none: a designed fill with the trade's drawn sign shows instead. */
export function pictureView(b: ShowcaseBusiness, c: ShowcaseContent, index = 0): PictureView {
  const p = pictureViews(c)[index]
  return p?.image ? p : { kind: 'none', image: null, alt: text(b.name, 120) || 'Our business' }
}

/** Who to credit for the content's stock pictures (the page's footer line). */
export const contentCredits = (c: Pick<ShowcaseContent, 'pictures' | 'services'> | null | undefined): StockCredit[] => pictureCredits([...(c?.pictures ?? []), ...(c?.services ?? [])])
