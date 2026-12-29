import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import type { StockCredit } from '../ai/stock-credits'
import type { ShowcaseWords, WordKey } from './words'

// Showcase: a one-page site for a business (its work, proof, reviews and contacts), sold as its own service. One
// row per site in the control plane (showcase_sites); the page is a studio page doc that showcase-service renders.

export type SocialNetwork = 'instagram' | 'facebook' | 'youtube' | 'x' | 'linkedin' | 'pinterest'

export interface ShowcaseBusiness {
  name: string
  tagline?: string
  /** What the business does, in a few words ("Wedding photographer", "Dental clinic"). */
  profession?: string
  about?: string
  logo?: string | null
  phone?: string
  /** Digits with the country code. */
  whatsapp?: string
  email?: string
  address?: string
  city?: string
  state?: string
  pincode?: string
  hours?: string
  /** Absolute URLs. */
  socials?: Partial<Record<SocialNetwork, string>>
  /** A map link for the address. */
  mapUrl?: string
  /** Where mapUrl points, read from it (lib/showcase/map-link.ts); the page's map shows it. */
  mapPin?: ShowcaseMapPin | null
  /** The language the site's words are written in, as a locale code ('hi', 'ta'); unset for English. It picks the script font. */
  language?: string
}

/** A map link's place: its coordinates, else the place as the link names it. */
export interface ShowcaseMapPin {
  /** The link it was read from: it counts only while the business's mapUrl is still this link. */
  from: string
  lat?: number
  lng?: number
  q?: string
}

export interface ShowcaseService {
  title: string
  description?: string
  price?: string
  image?: string | null
  /** A stock picture's photographer and library; the page's footer credits it. */
  credit?: StockCredit
  /** Suggested by the AI from the brief (lib/showcase/starter.ts) and not yet edited by the owner. */
  ai?: boolean
}

export interface ShowcaseWork {
  title: string
  description?: string
  image: string
  link?: string
}

export interface ShowcaseReview {
  name: string
  quote: string
  rating?: number
  source?: string
  avatar?: string | null
  /** When it was written, as the review says it ("2 months ago", "12 Mar 2024"). */
  date?: string
  /** Taken off the page by the owner: never shown, kept so it can come back (and so a lead's reviews are not put back). */
  hidden?: boolean
}

export interface ShowcaseStat {
  label: string
  value: string
}

export interface ShowcaseFaq {
  q: string
  a: string
  /** Suggested by the AI and not yet edited by the owner. */
  ai?: boolean
}

/** A picture for the page that is not the owner's work: a mood picture found (stock, credited) or made (ai) for it, or one they added. */
export interface ShowcasePagePicture {
  image: string
  alt?: string
  ai?: boolean
  /** Put there by an outreach sketch (not the owner's); a full design replaces it. */
  sketch?: boolean
  /** A stock photo's photographer and library; the page's footer credits it. */
  credit?: StockCredit
  /** Chosen for this picture of the page (BusinessPicture's index): shown there whatever the others are. */
  at?: number
}

export interface ShowcaseContent {
  services: ShowcaseService[]
  work: ShowcaseWork[]
  reviews: ShowcaseReview[]
  stats: ShowcaseStat[]
  faqs: ShowcaseFaq[]
  /** BusinessPicture shows these after the work photos; never presented as the owner's work. */
  pictures?: ShowcasePagePicture[]
  /** The page's words (words.ts): what a ready-made design's sections say, by key. */
  words?: ShowcaseWords
  /** The keys of the words the owner typed themselves: writing the words again keeps them. */
  typed?: WordKey[]
  /** Wishes no ready-made design could meet, kept for a custom design (newest last). */
  wishes?: ShowcaseWish[]
}

export interface ShowcaseWish {
  text: string
  at: string
  from: 'call' | 'portal'
}

export type ShowcaseStatus = 'draft' | 'live' | 'paused'

export interface ShowcaseSite {
  id: string
  tenantId: string | null
  ownerId: string
  /** Served at site-{slug}.jeffistores.in. */
  slug: string
  status: ShowcaseStatus
  business: ShowcaseBusiness
  content: ShowcaseContent
  /** The page (key 'showcase:home'), from the studio or a pre-built theme; null until made. */
  page: PageDoc | null
  theme: ThemeTokens | null
  /** Hosting is paid up to here; the trial is free from the first publish. */
  paidUntil: string | null
  /** End of the free trial, set at the first publish. */
  trialEndsAt: string | null
  renew: boolean
  /** The free AI generation was used; later ones are charged to the wallet. */
  freeGenerationUsedAt: string | null
  generations: number
  customDomain: string | null
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

/** What the page's parts read: live, the site row; in the studio preview, the owner's draft. */
export interface ShowcaseView {
  business: ShowcaseBusiness
  content: ShowcaseContent
  /** Where the lead form posts; null in the preview, where forms are inert. */
  leadEndpoint: string | null
  /** The site's country (its workspace's, ISO code): a site in Europe loads its map only on a click. */
  country?: string | null
}

/** What the LeadForm part posts (JSON) to `leadEndpoint`. Name and one of phone or email are filled. */
export interface ShowcaseLeadInput {
  name: string
  phone?: string
  email?: string
  message?: string
  /** A honeypot: hidden from people, so a filled one is a bot. */
  website?: string
}

export const SHOWCASE_PAGE_KEY = 'showcase:home'
export const SHOWCASE_HOST_PREFIX = 'site-'
export const SHOWCASE_PRICE_INR = 200
/** The per-site Multilingual add-on: a showcase_multilingual line (ref = the site) on the workspace's subscription. */
export const SHOWCASE_MULTILINGUAL_PRICE_INR = 99
/** Free from the first publish; then a showcase_site line on the workspace's subscription. */
export const SHOWCASE_TRIAL_DAYS = 7
/** @deprecated SHOWCASE_TRIAL_DAYS. */
export const SHOWCASE_FREE_DAYS = SHOWCASE_TRIAL_DAYS
/** A redesign (any AI design of the page after the free one) costs this from the workspace's wallet, flat:
 *  ~₹150 of AI (10-11 Opus sections, 2026-12-20) with a margin. */
export const SHOWCASE_REDESIGN_PRICE_INR = 199
/** One picture made by AI for the page, from the same wallet, flat. */
export const SHOWCASE_PICTURE_PRICE_INR = 20

export const emptyShowcaseContent = (): ShowcaseContent => ({ services: [], work: [], reviews: [], stats: [], faqs: [] })
