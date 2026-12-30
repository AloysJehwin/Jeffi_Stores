import { socialUrl, whatsappDigits } from '@/lib/catalog/store-socials'
import { cleanStockCredit, isStockImageUrl } from '@/lib/ai/stock-credits'
import type { ShowcaseBusiness, ShowcaseContent, ShowcaseFaq, ShowcaseMapPin, ShowcasePagePicture, ShowcaseReview, ShowcaseService, ShowcaseStat, ShowcaseWish, ShowcaseWork, SocialNetwork } from './types'
import { publicText } from './public-text'
import { cleanWords, type WordKey } from './words'

// What an owner types into a Showcase (the signup's Details step, the dashboard editor), trimmed, capped and checked:
// links and pictures must be https (pictures are the owner's uploads), socials become profile URLs, WhatsApp digits
// with the country code. Pure, so the forms and the routes read the same rules.

export const SHOWCASE_LIMITS = { services: 24, work: 30, reviews: 20, stats: 8, faqs: 20, pictures: 6, wishes: 20 } as const
/** A place BusinessPicture can name (its index). */
export const isPictureIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < SHOWCASE_LIMITS.pictures
export const SHOWCASE_SOCIALS: SocialNetwork[] = ['instagram', 'facebook', 'youtube', 'x', 'linkedin', 'pinterest']

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown) => (Array.isArray(v) ? v : [])
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
/** Multi-line text (about, descriptions, answers): line breaks kept, runs of blank lines folded. */
const para = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '')
const https = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : ''
  return /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s<>"'`\\]*)?$/i.test(s) && s.length <= 2000 ? s : ''
}
const opt = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null)) as T
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** A profile link from a handle or URL, or '' when it is neither. */
export const showcaseSocialUrl = (network: SocialNetwork, input: unknown) => socialUrl(network, input) || ''

/** A map pin only beside the link it was read from, with coordinates on the globe or a short place name. */
export function cleanMapPin(input: unknown, link: string): ShowcaseMapPin | null {
  const p = rec(input)
  if (!link || p.from !== link) return null
  const { lat, lng } = p
  if (typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { from: link, lat, lng }
  const q = text(p.q, 200)
  return q ? { from: link, q } : null
}

export function cleanBusiness(input: unknown): ShowcaseBusiness {
  const b = rec(input)
  const socials: Partial<Record<SocialNetwork, string>> = {}
  const s = rec(b.socials)
  for (const n of SHOWCASE_SOCIALS) {
    const url = showcaseSocialUrl(n, s[n])
    if (url) socials[n] = url
  }
  const phone = text(b.phone, 20)
  const email = text(b.email, 200).toLowerCase()
  const pincode = text(b.pincode, 6)
  return {
    name: text(b.name, 120),
    ...opt({
      // Never a note about the job: what the call or the owner asked is no text of theirs.
      tagline: publicText(text(b.tagline, 160)),
      profession: publicText(text(b.profession, 120)),
      about: publicText(para(b.about, 2000)),
      logo: https(b.logo) || null,
      phone: phone.replace(/\D/g, '').length >= 8 ? phone : '',
      whatsapp: whatsappDigits(b.whatsapp) || '',
      email: EMAIL.test(email) ? email : '',
      address: text(b.address, 300),
      city: text(b.city, 80),
      state: text(b.state, 80),
      pincode: /^\d{6}$/.test(pincode) ? pincode : '',
      hours: text(b.hours, 160),
      socials: Object.keys(socials).length ? socials : undefined,
      mapUrl: https(b.mapUrl),
      mapPin: cleanMapPin(b.mapPin, https(b.mapUrl)),
      language: /^[a-z]{2}$/.test(text(b.language, 2)) && text(b.language, 2) !== 'en' ? text(b.language, 2) : '',
    }),
  }
}

// The AI's suggestions keep their mark until the owner edits them (the editor drops it).
const ai = (x: Record<string, unknown>) => (x.ai === true ? { ai: true as const } : {})

// A credit stays only while the picture is still the stock file it names (a replaced picture loses it).
const creditOf = (x: Record<string, unknown>) => (isStockImageUrl(x.image) ? cleanStockCredit(x.credit) : null)

export function cleanContent(input: unknown): ShowcaseContent {
  const c = rec(input)
  const services: ShowcaseService[] = list(c.services)
    .map(rec)
    .map(x => opt({ title: text(x.title, 120), description: publicText(para(x.description, 600)), price: text(x.price, 60), image: https(x.image) || null, credit: creditOf(x), ...ai(x) }) as ShowcaseService)
    .filter(x => x.title)
    .slice(0, SHOWCASE_LIMITS.services)
  const work: ShowcaseWork[] = list(c.work)
    .map(rec)
    .map(x => opt({ title: text(x.title, 120), description: para(x.description, 600), image: https(x.image), link: https(x.link) }) as ShowcaseWork)
    .filter(x => x.image)
    .slice(0, SHOWCASE_LIMITS.work)
  const reviews: ShowcaseReview[] = list(c.reviews)
    .map(rec)
    .map(x => {
      const rating = Math.round(Number(x.rating))
      return opt({ name: text(x.name, 80), quote: para(x.quote, 800), rating: rating >= 1 && rating <= 5 ? rating : undefined, source: text(x.source, 60), avatar: https(x.avatar) || null, date: text(x.date, 40), hidden: x.hidden === true || undefined })
    })
    .filter(x => x.name && x.quote)
    .slice(0, SHOWCASE_LIMITS.reviews)
  const stats: ShowcaseStat[] = list(c.stats)
    .map(rec)
    .map(x => ({ value: text(x.value, 30), label: text(x.label, 80) }))
    .filter(x => x.value && x.label)
    .slice(0, SHOWCASE_LIMITS.stats)
  const faqs: ShowcaseFaq[] = list(c.faqs)
    .map(rec)
    .map(x => ({ q: publicText(text(x.q ?? x.question, 200)), a: publicText(para(x.a ?? x.answer, 1500)), ...ai(x) }))
    .filter(x => x.q && x.a)
    .slice(0, SHOWCASE_LIMITS.faqs)
  const pictures: ShowcasePagePicture[] = list(c.pictures)
    .map(rec)
    .map(x => opt({ image: https(x.image), alt: text(x.alt, 120), ...ai(x), ...(x.sketch === true ? { sketch: true as const } : {}), credit: creditOf(x), at: isPictureIndex(x.at) ? x.at : undefined }) as ShowcasePagePicture)
    .filter(x => x.image)
    .slice(0, SHOWCASE_LIMITS.pictures)
  const words = cleanWords(c.words)
  for (const k of Object.keys(words) as WordKey[]) {
    if ((k as string) === 'trade') continue
    const v = publicText(words[k])
    if (v) words[k] = v
    else delete words[k]
  }
  const typed = [...new Set(list(c.typed).filter((k): k is WordKey => typeof k === 'string' && k in words && k !== 'trade'))]
  const wishes: ShowcaseWish[] = list(c.wishes)
    .map(rec)
    .map(x => ({ text: text(x.text, 300), at: text(x.at, 40), from: x.from === 'call' ? ('call' as const) : ('portal' as const) }))
    .filter(x => x.text && x.at)
    .slice(-SHOWCASE_LIMITS.wishes)
  return { services, work, reviews, stats, faqs, ...(pictures.length ? { pictures } : {}), ...(Object.keys(words).length ? { words } : {}), ...(typed.length ? { typed } : {}), ...(wishes.length ? { wishes } : {}) }
}

/** The ways a visitor can reach the business (a Showcase needs one). */
export const contactChannels = (b: ShowcaseBusiness) => [b.phone, b.whatsapp, b.email].filter(Boolean).length

/** What stops the Details step: a name and one contact channel. The address is checked on its own. */
export function businessIssues(b: ShowcaseBusiness): string[] {
  const issues: string[] = []
  if ((b.name ?? '').length < 2) issues.push('Give your business a name.')
  if (!contactChannels(b)) issues.push('Add a phone number, a WhatsApp number or an email, so people can reach you.')
  return issues
}
