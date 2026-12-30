import type { SectionKind } from '../site/themes/showcase/types'
import type { ShowcaseBusiness, ShowcaseContent, ShowcaseService } from './types'
import { publicNote } from './public-text'
import { businessView } from './views'
import { kindInWords, kindOfBusiness, type TradeKind } from '../site/themes/showcase/trades'

// A Showcase page's words as data. A ready-made design's sections hold no text of their own: every heading, sentence
// and button they show that is not a fact of the business (its name, contacts, hours, services, reviews) is a word
// under a fixed key, read through <Words> (code/parts/showcase.tsx), plus a few fixed labels from the message files.
// So a page changes design and keeps its words, and each word can be changed alone. Kept in content.words; a key with
// no word of its own says the business's tagline or story where it fits, else a neutral text of its trade, which
// states nothing as a fact: no number, price, time, rating or boast (starter.ts makesClaim), no promise.

export const SHOWCASE_TRADES = ['food', 'beauty', 'health', 'repair', 'shop', 'teaching', 'events', 'office', 'stay', 'other'] as const
export type Trade = (typeof SHOWCASE_TRADES)[number]
export const isTrade = (v: unknown): v is Trade => (SHOWCASE_TRADES as readonly unknown[]).includes(v)

type WordKind = 'title' | 'text' | 'button'
const w = <K extends string>(key: K, max: number, kind: WordKind, section: Exclude<SectionKind, 'header'>, what: string) => ({ key, max, kind, section, what })

/** Every word a design can say: its key, longest length, kind, the section it belongs to and what it is for. */
export const WORDS = [
  w('eyebrow', 40, 'title', 'opening', 'a few words above the headline: what the business is'),
  w('headline', 60, 'title', 'opening', 'the opening headline'),
  w('lead', 160, 'text', 'opening', 'one or two sentences under the headline'),
  w('cta', 24, 'button', 'opening', 'the main button, to get in touch (it calls, opens WhatsApp, an email or the form: never name the way)'),
  w('cta2', 24, 'button', 'opening', 'the second button, to the services'),
  w('services_title', 50, 'title', 'services', 'heading over the services'),
  w('services_lead', 140, 'text', 'services', 'a sentence under that heading'),
  w('why_title', 50, 'title', 'why', 'heading over three reasons to choose the business'),
  w('why1_title', 30, 'title', 'why', 'the first reason, in a few words'),
  w('why1_text', 110, 'text', 'why', 'the first reason, in one sentence'),
  w('why2_title', 30, 'title', 'why', 'the second reason, in a few words'),
  w('why2_text', 110, 'text', 'why', 'the second reason, in one sentence'),
  w('why3_title', 30, 'title', 'why', 'the third reason, in a few words'),
  w('why3_text', 110, 'text', 'why', 'the third reason, in one sentence'),
  w('story_title', 50, 'title', 'story', 'heading over the story'),
  w('story_text', 420, 'text', 'story', "the business's story, a short paragraph"),
  w('numbers_title', 50, 'title', 'numbers', 'heading over the numbers'),
  w('work_title', 50, 'title', 'work', 'heading over the pictures of their work'),
  w('work_lead', 140, 'text', 'work', 'a sentence under that heading'),
  w('reviews_title', 50, 'title', 'reviews', 'heading over what clients say'),
  w('reviews_lead', 140, 'text', 'reviews', 'a sentence under that heading'),
  w('steps_title', 50, 'title', 'steps', 'heading over three steps of working with them'),
  w('step1_title', 30, 'title', 'steps', 'the first step, in a few words'),
  w('step1_text', 110, 'text', 'steps', 'the first step, in one sentence'),
  w('step2_title', 30, 'title', 'steps', 'the second step, in a few words'),
  w('step2_text', 110, 'text', 'steps', 'the second step, in one sentence'),
  w('step3_title', 30, 'title', 'steps', 'the third step, in a few words'),
  w('step3_text', 110, 'text', 'steps', 'the third step, in one sentence'),
  w('questions_title', 50, 'title', 'questions', 'heading over the questions'),
  w('questions_lead', 140, 'text', 'questions', 'a sentence under that heading'),
  w('visit_title', 50, 'title', 'visit', 'heading over where to find them'),
  w('visit_lead', 140, 'text', 'visit', 'a sentence under that heading'),
  w('call_title', 60, 'title', 'call', 'a band that asks visitors to get in touch'),
  w('call_lead', 120, 'text', 'call', 'a sentence in that band'),
  w('contact_title', 50, 'title', 'contact', 'heading over the ways to reach them and the form'),
  w('contact_lead', 160, 'text', 'contact', 'a sentence under that heading'),
  w('footer_line', 120, 'text', 'footer', 'a closing line in the footer'),
] as const

export type WordKey = (typeof WORDS)[number]['key']
export type WordSpec = (typeof WORDS)[number]
export const WORD_KEYS = WORDS.map(x => x.key) as WordKey[]
const SPEC = new Map<string, WordSpec>(WORDS.map(x => [x.key, x]))
export const wordSpec = (key: string): WordSpec | null => SPEC.get(key) ?? null

/** What content.words holds: the words written for this business (by its owner or the AI) and its trade. */
export type ShowcaseWords = Partial<Record<WordKey, string>> & { trade?: Trade; reading?: typeof READING }

// The mark of a page drawn by the current generator: its trade read from the kinds, the kind's neutral words, full
// pages and menus numbered without gaps. A page without it was drawn before and keeps everything as it was: nothing a
// visitor sees changes through a release alone (and nothing is translated again).
export const READING = 2
export const freshReading = (words: { reading?: unknown } | null | undefined) => words?.reading === READING
/** A page drawn by the current generator carries the mark in its settings; the site's words take it when it goes on the site. */
export const freshPage = (page: { settings?: Record<string, unknown> } | null | undefined) => page?.settings?.reading === READING
/** Every word, always with a text. */
export type WordsView = Record<WordKey, string>

/** A word cut to its longest length, at a space where one is near the end. */
export function fitWord(v: unknown, max: number): string {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
  if (s.length <= max) return s
  const at = s.slice(0, max + 1).lastIndexOf(' ')
  return (at >= max * 0.6 ? s.slice(0, at) : s.slice(0, max)).replace(/[\s,;:–—-]+$/, '')
}

export function cleanWords(raw: unknown): ShowcaseWords {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: ShowcaseWords = {}
  for (const x of WORDS) {
    const s = fitWord(o[x.key], x.max)
    if (s) out[x.key] = s
  }
  if (isTrade(o.trade)) out.trade = o.trade
  if (o.reading === READING) out.reading = READING
  return out
}

// ── The trade ────────────────────────────────────────────────────────────────────────────────────

// First match wins, so a wedding photographer is events before a studio is anything else.
const TRADE_WORDS: [Trade, RegExp][] = [
  ['food', /\b(restaurants?|caf[eé]s?|bakery|bakers?|cakes?|sweets?|mithai|confectioner\w*|caterers?|catering|cloud kitchen|kitchen|food|foods|tiffin|mess|dhaba|biryani|pizza\w*|juices?|tea|coffee|snacks?|bistro|canteen|eatery|dairy|ice ?creams?|chaat)\b/i],
  ['beauty', /\b(salons?|parlou?rs?|beauty|beautician|spa|makeup|make-up|bridal|mehe?ndi|nails?|hair\w*|barbers?|grooming|skin ?care|threading|waxing|tattoo\w*|cosmetolog\w*)\b/i],
  ['health', /\b(clinics?|doctors?|dental|dentists?|physio\w*|hospitals?|pharmacy|chemists?|medical|health\w*|ayurved\w*|homeo\w*|yoga|therap\w*|diagnostic\w*|labs?|optic\w*|opticians?|eye care|veterinar\w*|vets?|nursing|counsell?\w*|nutrition\w*|dietitians?|gyms?|fitness)\b/i],
  ['events', /\b(events?|weddings?|photograph\w*|photo ?studios?|videograph\w*|decorat\w*|planners?|dj|florists?|tent|mandap|party|parties|celebrations?|banquets?|anchors?)\b/i],
  ['repair', /\b(repairs?|repairing|service cent(re|er)|mechanics?|garage|plumb\w*|electricians?|electrical works?|carpent\w*|appliances?|cleaning|cleaners?|pest|painting|painters?|welding|tailor\w*|alterations?|cobblers?|locksmiths?|installations?|ac service|servicing)\b/i],
  ['teaching', /\b(tuitions?|tutors?|tutoring|coaching|classes|class|academy|academies|schools?|institutes?|training|teachers?|lessons?|dance|driving school|courses?)\b/i],
  ['stay', /\b(hotels?|homestays?|home stays?|guest ?houses?|resorts?|lodges?|hostels?|villas?|cottages?|b ?& ?b|bnb|inns?|paying guests?|pg|rooms)\b/i],
  ['office', /\b(consult\w*|accountants?|accounting|chartered|lawyers?|advocates?|legal|tax\w*|insurance|real estate|property|properties|agency|agencies|architects?|interiors?|interior design\w*|marketing|software|it services|travel agents?|travels|tours?|finance|loans?|printing|printers?|courier)\b/i],
  ['shop', /\b(shops?|stores?|boutiques?|showrooms?|mart|traders?|trading|textiles?|sarees?|jewell?ery|jewell?ers?|electronics|hardware|furniture|stationery|books?|gifts?|toys?|footwear|garments?|fashion|supermarkets?|kirana|provisions?|wholesale|retail|dealers?|distributors?|emporium|opticals?)\b/i],
]

/**
 * The trade a business is in, from its category or profession and its services; 'other' when nothing tells. `fresh`
 * for a page drawn now (READING): the kinds are read first. Without it the reading of the pages drawn before.
 */
export function tradeOf(category: string | null | undefined, services?: Pick<ShowcaseService, 'title'>[] | null, fresh = false): Trade {
  for (const text of [category ?? '', (services ?? []).map(s => s?.title ?? '').join(' ')]) {
    if (!text.trim()) continue
    // The kinds (themes/showcase/trades.ts) first: "Candy store" is food, not a shop.
    const kind = fresh ? kindInWords(text) : null
    if (kind) return kind.trade
    const hit = TRADE_WORDS.find(([, re]) => re.test(text))
    if (hit) return hit[0]
  }
  return 'other'
}

// ── Neutral words ────────────────────────────────────────────────────────────────────────────────

type Neutral = Omit<WordsView, 'cta'>

const BASE: Neutral = {
  eyebrow: 'Welcome',
  headline: 'Good work, done with care',
  lead: 'Tell us what you need and we will take it from there.',
  cta2: 'See what we do',
  services_title: 'What we do',
  services_lead: 'Here is what we offer. If you need something you do not see, tell us.',
  why_title: 'What you can expect',
  why1_title: 'Clear answers',
  why1_text: 'Ask us anything before you decide, and we will give you a straight answer.',
  why2_title: 'Care in the details',
  why2_text: 'We take the time to get the small things right, from the first hello to the finish.',
  why3_title: 'Easy to reach',
  why3_text: 'Questions are always welcome, big or small.',
  story_title: 'About us',
  story_text: 'We are glad you found us. Say hello and tell us what you are looking for, and we will be happy to help.',
  numbers_title: 'At a glance',
  work_title: 'Our work',
  work_lead: 'A few recent pictures, shown as they are.',
  reviews_title: 'Kind words',
  reviews_lead: 'What people tell us, in their own words.',
  steps_title: 'How it works',
  step1_title: 'Tell us what you need',
  step1_text: 'Send us a few words about what you are looking for. That is enough to start.',
  step2_title: 'We talk it through',
  step2_text: 'We come back to you with questions, ideas and what it would take.',
  step3_title: 'We get it done',
  step3_text: 'Once you are happy with the plan, we handle the rest.',
  questions_title: 'Questions, answered',
  questions_lead: 'The things people usually ask first. If yours is not here, we are happy to answer it.',
  visit_title: 'Where to find us',
  visit_lead: 'We would be glad to see you.',
  call_title: 'Have a question? Just ask.',
  call_lead: 'One message is all it takes to get started.',
  contact_title: 'Get in touch',
  contact_lead: 'Leave your details and a short note, and we will get back to you as soon as we can.',
  footer_line: 'Thank you for stopping by. We are always glad to hear from you.',
}

const NEUTRAL: Record<Trade, Partial<Neutral>> = {
  food: {
    eyebrow: 'Food and drink',
    headline: 'Good food, made with care',
    lead: 'Come in, sit down and enjoy the food. We would love to cook for you.',
    cta2: 'See the menu',
    services_title: 'On the menu',
    services_lead: 'A taste of what we make. Ask us about anything you do not see here.',
    why1_title: 'Made with care',
    why1_text: 'We take our time in the kitchen and care about every plate.',
    why2_title: 'A warm welcome',
    why2_text: 'Come as you are. We are always happy to see a new face.',
    work_title: 'From our kitchen',
    work_lead: 'A few pictures of what we make, shown as they are.',
    reviews_title: 'What our guests say',
    visit_title: 'Come and see us',
  },
  beauty: {
    eyebrow: 'Beauty and care',
    headline: 'Take some time for yourself',
    lead: 'Relax while we take care of the details. Tell us what you would like and we will find a time that suits you.',
    cta2: 'See our services',
    services_title: 'Our services',
    services_lead: 'Ask us what would suit you. We are happy to help you choose.',
    why1_title: 'Time for you',
    why1_text: 'We take our time, so you can sit back and relax.',
    work_title: 'Recent looks',
    work_lead: 'A few recent pictures of our work, shown as they are.',
    visit_title: 'Visit us',
  },
  health: {
    eyebrow: 'Health and care',
    headline: 'Care for you and your family',
    lead: 'Ask us your questions and we will explain your options clearly. Getting in touch is simple.',
    cta2: 'How we can help',
    services_title: 'How we can help',
    services_lead: 'Here is how we can help. If you are not sure what you need, ask us.',
    why1_title: 'Time to listen',
    why1_text: 'We take the time to hear you out and answer your questions.',
    why2_title: 'Clear explanations',
    why2_text: 'We explain what we suggest and why, in plain words.',
    work_title: 'Take a look around',
    work_lead: 'A few pictures, so you know what to expect when you visit.',
    reviews_title: 'What people say',
    visit_title: 'How to find us',
  },
  repair: {
    eyebrow: 'Repairs and service',
    headline: 'Repairs done with care',
    lead: 'Tell us what is wrong and we will talk you through it. Getting in touch is the first step.',
    cta2: 'What we fix',
    services_title: 'What we fix',
    services_lead: 'Here is what we work on. If yours is not on the list, ask us anyway.',
    why1_title: 'Straight answers',
    why1_text: 'We tell you what we find and talk it through with you.',
    why2_title: 'Careful work',
    why2_text: 'We treat your things the way we would treat our own.',
    work_title: 'Recent jobs',
    work_lead: 'A few jobs we have done, shown as they are.',
    step1_title: 'Tell us the problem',
    step1_text: 'Describe what is wrong in a few words. A photo helps too.',
    step2_title: 'We take a look',
    step2_text: 'We come back to you with what we found and what it would take.',
    step3_title: 'We fix it',
    step3_text: 'Once you agree, we get to work and keep you posted.',
  },
  shop: {
    eyebrow: 'Our shop',
    headline: 'Come in and have a look',
    lead: 'Drop by to see what is in store, or ask us about something in particular.',
    cta2: 'See what we have',
    services_title: 'What you will find',
    services_lead: 'A few of the things we carry. Ask us about anything you do not see here.',
    why1_title: 'Help when you need it',
    why1_text: 'Not sure what to choose? Ask us and we will help you find it.',
    why2_title: 'Take your time',
    why2_text: 'Look around at your own pace. There is no rush.',
    work_title: 'A look inside',
    work_lead: 'A few pictures of the shop and what we carry, shown as they are.',
    reviews_title: 'What customers say',
    visit_title: 'Visit the shop',
  },
  teaching: {
    eyebrow: 'Classes and coaching',
    headline: 'Learning that fits you',
    lead: 'Tell us what you want to learn and we will help you find the right place to start.',
    cta2: 'See our classes',
    services_title: 'Our classes',
    services_lead: 'Here is what we teach. Ask us which class would suit you.',
    why1_title: 'Personal attention',
    why1_text: 'We get to know each learner and go at a pace that suits them.',
    why2_title: 'Clear explanations',
    why2_text: 'We explain things simply and make sure every question gets an answer.',
    work_title: 'A look at our classes',
    work_lead: 'A few pictures from our classes, shown as they are.',
    reviews_title: 'What people say',
    step1_title: 'Get in touch',
    step1_text: 'Tell us what you want to learn and where you are now.',
    step2_title: 'Find your class',
    step2_text: 'We suggest a class or a plan that fits you.',
    step3_title: 'Start learning',
    step3_text: 'Join in and learn at a pace that suits you.',
  },
  events: {
    eyebrow: 'Events and celebrations',
    headline: 'Moments worth celebrating',
    lead: 'Tell us about your occasion and we will help you plan the details, big and small.',
    cta2: 'What we offer',
    services_title: 'What we offer',
    services_lead: 'Here is how we can help with your day. Ask us about anything you have in mind.',
    why1_title: 'Your day, your way',
    why1_text: 'We listen first and plan around what matters to you.',
    why2_text: 'Every small thing is looked after, so you can enjoy the day.',
    work_title: 'Recent events',
    work_lead: 'A few moments from events we have been part of, shown as they are.',
    step1_title: 'Tell us your plans',
    step1_text: 'Share the occasion, the place and what you have in mind.',
    step2_title: 'We plan it together',
    step2_text: 'We come back with ideas and what it would take.',
    step3_title: 'Enjoy the day',
    step3_text: 'You relax while we handle the details.',
  },
  office: {
    eyebrow: 'Professional services',
    headline: 'Clear advice when you need it',
    lead: 'Tell us about your situation and we will help you understand your options.',
    cta2: 'How we can help',
    services_title: 'How we can help',
    services_lead: 'Here is what we do. If your question is not covered, ask us anyway.',
    why1_title: 'Plain words',
    why1_text: 'We explain things simply, without jargon.',
    why2_title: 'Careful work',
    why2_text: 'We go through every detail with care.',
  },
  stay: {
    eyebrow: 'Stay with us',
    headline: 'A place to rest and feel at home',
    lead: 'Tell us your dates and what you need, and we will help you plan your stay.',
    cta2: 'What we offer',
    services_title: 'What we offer',
    services_lead: 'Here is what we offer. Ask us about anything you would like during your stay.',
    why1_title: 'A warm welcome',
    why1_text: 'We are happy to help you settle in and feel at home.',
    work_title: 'Take a look around',
    work_lead: 'A few pictures of the place, shown as they are.',
    reviews_title: 'What guests say',
    visit_title: 'How to find us',
  },
  other: {},
}

/** The main button's words when none is written: they say what it does with the way the business can be reached. */
const CTA = { phone: 'Call us', whatsapp: 'Message us', email: 'Email us', form: 'Send us a message' } as const

/** The neutral words of a trade (a page's words before any is written). */
export const neutralWords = (trade: Trade, reach: keyof typeof CTA = 'form'): WordsView => ({ ...BASE, ...NEUTRAL[trade], cta: CTA[reach] })

/** The longest sentence-whole start of a text that fits `max` (the story's first sentences), else '' . */
function opening(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const cut = s.slice(0, max + 1)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('। '))
  return end >= max * 0.4 ? cut.slice(0, end + 1) : fitWord(s, max)
}

/** The way the business is reached first: a call, WhatsApp, an email, else the form on the page. */
export function reachOf(b: ShowcaseBusiness): keyof typeof CTA {
  const v = businessView(b)
  return v.phoneUrl ? 'phone' : v.whatsappUrl ? 'whatsapp' : v.emailUrl ? 'email' : 'form'
}

/**
 * Every word of the page: its own where written, else the business's tagline (headline, or the lead when it is too
 * long for one), profession (eyebrow) and story (about), else the trade's neutral words. One text never says twice.
 */
/** `kind` fixes the kind of business whose neutral words are shown; read from the business when not given. */
export function wordsView(words: ShowcaseWords | null | undefined, b: ShowcaseBusiness, trade?: Trade | null, kind?: TradeKind | null): WordsView {
  const own = cleanWords(words)
  const fresh = freshReading(own)
  for (const w of WORD_KEYS) {
    const v = publicNote(own[w])
    if (v) own[w] = v
    else delete own[w]
  }
  const t = trade ?? own.trade ?? tradeOf(b.profession, null, fresh)
  // A fresh page's kind's own words, while it is of the page's trade (one set for another trade wins).
  const k = fresh ? (kind ?? kindOfBusiness({ category: b.profession, name: b.name }, t)) : null
  const neutral = { ...neutralWords(t, reachOf(b)), ...(k && k.trade === t ? k.say : {}) }
  const fits = (v: string | undefined, max: number) => {
    const s = (v ?? '').replace(/\s+/g, ' ').trim()
    return s.length <= max ? s : ''
  }
  // Drawn from what is saved: a sentence that can only be a note about the job is never shown.
  const tagline = publicNote((b.tagline ?? '').replace(/\s+/g, ' ').trim())
  const headline = own.headline || fits(tagline, 60) || neutral.headline
  const lead = own.lead || (tagline && tagline !== headline ? fits(tagline, 160) : '') || neutral.lead
  const story = own.story_text || opening(publicNote(b.about), 420) || neutral.story_text
  const out = { ...neutral, eyebrow: fits(b.profession, 40) || neutral.eyebrow, headline, lead, story_text: story }
  for (const k of WORD_KEYS) if (own[k]) out[k] = own[k]!
  return out
}

// ── What <Words> binds ───────────────────────────────────────────────────────────────────────────

/** The short fixed labels a section may show, from the message files (ui.showcaseParts.labels). */
export const LABEL_KEYS = ['call', 'whatsapp', 'email', 'directions', 'hours', 'address', 'phone', 'backToTop', 'sections', 'viewProject', 'follow', 'rated', 'about', 'services', 'gallery', 'reviews', 'questions', 'contact'] as const
export type LabelKey = (typeof LABEL_KEYS)[number]
export type WordLabels = Record<LabelKey, string>

/** The labels in English, as the message files have them (tests, and a page drawn outside a request). */
export const LABELS_EN: WordLabels = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  directions: 'Get directions',
  hours: 'Hours',
  address: 'Address',
  phone: 'Phone',
  backToTop: 'Back to top',
  sections: 'Sections',
  viewProject: 'View project',
  follow: 'Follow us',
  rated: 'Rated',
  about: 'About',
  services: 'Services',
  gallery: 'Gallery',
  reviews: 'Reviews',
  questions: 'Questions',
  contact: 'Contact',
}

export interface ReachView {
  href: string
  icon: 'phone' | 'message-circle' | 'mail' | 'arrow-right'
  /** The way's own label: "Call", "WhatsApp", "Email", or "Contact" for the form. */
  label: string
  target: '_self' | '_blank'
}

export interface WordsRecord extends WordsView {
  label: WordLabels
  /** The page's sections as links; a link to a section the page does not draw is left out when it renders. */
  nav: { label: string; href: string }[]
  reach: ReachView
}

export function wordsRecord(view: { business: ShowcaseBusiness; content: ShowcaseContent }, labels: WordLabels): WordsRecord {
  const b = businessView(view.business)
  const words = view.content.words
  const trade = words?.trade ?? tradeOf(view.business.profession, view.content.services, freshReading(words))
  const reach: ReachView = b.phoneUrl
    ? { href: b.phoneUrl, icon: 'phone', label: labels.call, target: '_self' }
    : b.whatsappUrl
      ? { href: b.whatsappUrl, icon: 'message-circle', label: labels.whatsapp, target: '_blank' }
      : b.emailUrl
        ? { href: b.emailUrl, icon: 'mail', label: labels.email, target: '_self' }
        : { href: '#contact', icon: 'arrow-right', label: labels.contact, target: '_self' }
  const nav = (
    [
      ['about', '#about'],
      ['services', '#services'],
      ['gallery', '#work'],
      ['reviews', '#reviews'],
      ['questions', '#faq'],
      ['contact', '#contact'],
    ] as const
  ).map(([k, href]) => ({ label: labels[k], href }))
  return { ...wordsView(words, view.business, trade), label: labels, nav, reach }
}

/** What a section's render function reads of <Words> (for the AI and the validator). */
export const WORDS_BINDING: Record<string, string> = {
  ...Object.fromEntries(WORDS.map(x => [x.key, `${x.what} (at most ${x.max} characters, never empty)`])),
  label: `short fixed labels: ${LABEL_KEYS.map(k => `label.${k}`).join(', ')}`,
  nav: "the page's sections as links: array of { label, href }",
  reach: '{ href, icon, label, target }: the first way to reach the business (a call, WhatsApp, an email, else the form at #contact)',
}
