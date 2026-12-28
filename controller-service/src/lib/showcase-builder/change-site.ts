import 'server-only'
import { askJson, StudioAiDownError, StudioBudgetError } from '@/lib/site/studio/ai'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseWish } from '@/lib/showcase/types'
import { WORD_KEYS, wordSpec, wordsView, type WordKey } from '@/lib/showcase/words'
import { isSectionKind, showcaseDesign, versionOf, type SectionKind } from '@/lib/site/themes/showcase'
import { LOOK_PALETTES } from '@/lib/site/themes/showcase/palettes'
import { siteFunded } from './budget'
import { recipeOf, setWord, showSection, siteTrade, useDesign, useSection, whatItHas, type DesignResult } from './design'
import { PALETTE_WORDS, STYLE_WORDS } from './look-words'
import { pickDesign } from './pick'
import { changePhoto } from './change-photo'
import { rewriteWord } from './write-words'
import { startShowcaseStudio } from './studio'

// One wish about a site, from a call or the portal, done as far as a ready-made design can: by rules first, else a
// small model routes it. Colours, another design, a section's version, hiding or showing one and the details cost
// nothing; a picture comes from the free photo libraries; a text is one small rewrite of just that text. What no
// design can do is kept on the site for a custom design (content.wishes) and said honestly. The answer is what was done.

export type ChangeKind = 'photo' | 'text' | 'look' | 'section' | 'detail'
export type WishFrom = ShowcaseWish['from']

export interface ChangeDone {
  what: ChangeKind
  /** A few words: "the colours", "the services", "the headline". */
  label: string
  ok: boolean
  /** What was done (or why not), in plain words for the person. */
  said: string
  /** Kept for a custom design: no ready-made design can do it. */
  noted?: boolean
  /** One of the business details, changed where the details are. */
  form?: boolean
  /** The text a person set: a later run of the words keeps it. */
  key?: WordKey
}

/** The call's part in a change: told when work starts; a detail saved its own way (the call's brief). */
export interface ChangeHooks {
  started?(what: ChangeKind, label: string): Promise<void> | void
  /** Null when it is not this hook's to save: the site's details take it. */
  saveDetail?(field: DetailField, value: string): Promise<boolean | null>
}

export type Route =
  | { action: 'colours'; colours?: string }
  | { action: 'look' }
  | { action: 'section' | 'hide' | 'show'; kind: SectionKind }
  | { action: 'photo'; subject: string }
  | { action: 'text'; key: WordKey; text?: string }
  | { action: 'detail'; field: DetailField; value: string }
  | { action: 'form' }
  | { action: 'none' }

const DETAILS = ['hours', 'address', 'city', 'tagline', 'profession', 'about'] as const
export type DetailField = (typeof DETAILS)[number]
const DETAIL_MAX: Record<DetailField, number> = { hours: 120, address: 200, city: 60, tagline: 160, profession: 60, about: 1200 }

export const SECTION_NAMES: Record<SectionKind, string> = {
  header: 'the header',
  opening: 'the opening',
  services: 'the services',
  why: 'the reasons to choose them',
  story: 'the story',
  numbers: 'the numbers',
  work: 'the work photos',
  reviews: 'the reviews',
  steps: 'the steps',
  questions: 'the questions',
  visit: 'where to find them',
  call: 'the call band',
  contact: 'the contact section',
  footer: 'the footer',
}

const KIND_WORDS: [SectionKind, RegExp][] = [
  ['questions', /\b(questions?|faqs?)\b/i],
  ['reviews', /\b(reviews?|testimonials?|what (?:clients|customers|people) say)\b/i],
  ['services', /\b(services?|offerings?|what (?:we|you|they) (?:do|offer)|treatments|packages)\b/i],
  ['work', /\b(gallery|portfolio|projects?|our work|my work|work photos)\b/i],
  ['story', /\b(story|about (?:us|me|section))\b/i],
  ['steps', /\b(steps|how (?:it|we) works?|process)\b/i],
  ['numbers', /\b(numbers|stats|figures)\b/i],
  ['why', /\b(why (?:us|choose)|reasons)\b/i],
  ['visit', /\b(location|find us|map|directions)\b/i],
  ['contact', /\b(contact (?:section|form)|enquiry form|form)\b/i],
  ['call', /\b(call band|call to action)\b/i],
  ['opening', /\b(opening|hero|banner|top (?:part|section)|first (?:part|section))\b/i],
  ['footer', /\b(footer|bottom of the page)\b/i],
  ['header', /\b(header|top bar|navigation)\b/i],
]

const HIDE = /\b(remove|hide|take (?:it |them )?(?:out|off|away)|drop|delete|get rid of|no need for)\b|\b(?:don'?t|do not) (?:show|want|need)\b/i
const SHOW = /\b(show|bring back|put back|add back|include)\b/i
const OTHER = /\b(another|different|other|new|redo|switch|swap|change)\b/i
const PHOTO = /\b(photos?|pictures?|images?|pics?)\b/i
const LOOK = /\b(design|look|style|layout|theme)\b/i
const COLOUR = /\b(colou?rs?|shades?|palette)\b/i
// Quoted words; an apostrophe inside a word (it's) opens no quote.
const QUOTED = /(?:^|[\s:(])["“'‘]([^"“”]{2,160}?)["”'’](?=$|[\s.,!?;:)])/
const SAYS = /\b(headline|heading|title|tagline|line|text|button|wording)\b/i
const OPENING_WORDS = /\b(headline|heading|title|tagline|button)\b/i
const RESTYLE = /\b(differently|(?:another|different|other|new) (?:version|way|style|layout|look|design))\b/i
const FILLER = /\b(a|an|the|of|to|for|with|in|on|our|my|their|your|use|put|change|new|another|different|please|photo|photos|picture|pictures|image|images|pic|pics|main|top|opening|instead|show|add|make|it|this|that)\b/gi

const kindIn = (wish: string) => KIND_WORDS.find(([, re]) => re.test(wish))?.[0]

/** What a photo wish asks to be shown, in a few words ('' when it only asks for another one). */
export const photoSubject = (wish: string) => wish.replace(FILLER, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

/** A wish routed by rules alone, or null when only a model can tell. */
export function routeByRules(wish: string, ctx: { look: string | null; shown: SectionKind[]; hidden: SectionKind[] }): Route | null {
  const kind = kindIn(wish)
  const quoted = QUOTED.exec(wish)?.[1]?.trim()
  // A text: the heading, line or button of the section they name, the opening's when they name none.
  if (SAYS.test(wish) && (kind ? kind !== 'header' : OPENING_WORDS.test(wish))) {
    const key = textKey(kind ?? 'opening', wish)
    return key ? { action: 'text', key, ...(quoted ? { text: quoted } : {}) } : null
  }
  if (PHOTO.test(wish)) return !kind || kind === 'opening' ? { action: 'photo', subject: photoSubject(wish) } : null
  if (kind) {
    if (HIDE.test(wish)) return { action: 'hide', kind }
    if (SHOW.test(wish) && ctx.hidden.includes(kind)) return { action: 'show', kind }
    if (RESTYLE.test(wish) || LOOK.test(wish)) return { action: 'section', kind }
    return null
  }
  const look = ctx.look as keyof typeof LOOK_PALETTES | null
  const named = look ? LOOK_PALETTES[look].find(p => PALETTE_WORDS[p.id]?.test(wish)) : undefined
  if (named) return { action: 'colours', colours: named.id }
  if (STYLE_WORDS.some(([, re]) => re.test(wish)) || (LOOK.test(wish) && OTHER.test(wish))) return { action: 'look' }
  if (COLOUR.test(wish) && OTHER.test(wish)) return { action: 'colours' }
  return null
}

// The word a text wish means: the section's heading, or its line when they speak of one.
function textKey(kind: SectionKind, wish: string): WordKey | null {
  const line = /\b(line|text|sentence|lead)\b/i.test(wish) && !/\b(headline|heading|title)\b/i.test(wish)
  if (/\bbutton\b/i.test(wish)) return 'cta'
  if (kind === 'opening') return line ? 'lead' : /\btagline\b/i.test(wish) ? 'eyebrow' : 'headline'
  if (kind === 'footer') return 'footer_line'
  // A section's line is its lead, the story's its text.
  const key = line ? [`${kind}_lead`, `${kind}_text`].find(k => (WORD_KEYS as string[]).includes(k)) : undefined
  return (key as WordKey | undefined) ?? (`${kind}_title` as WordKey)
}

async function routeByModel(site: ShowcaseSiteRow, wish: string, ctx: { look: string | null; shown: SectionKind[] }): Promise<Route | null> {
  const words = wordsView(site.content.words, site.business, siteTrade(site))
  const keys = WORD_KEYS.filter(k => ctx.shown.includes((wordSpec(k)?.section ?? 'opening') as SectionKind))
  const palettes = ctx.look ? LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES].map(p => p.id) : []
  const out = await askJson<Record<string, unknown>>(
    `You sort one wish about a one-page website into one action. Actions: "colours" (another colour set; "colours" one of: ${palettes.join(', ') || 'none'}), "look" (another design or style for the whole page), "section" (another version of one section, "kind"), "hide" (take a section out, "kind"), "show" (bring one back, "kind"), "photo" (a new or other picture, "subject" in a few words), "text" (change one text, "key"; "text" only when they dictate the exact words), "detail" (a business detail: "field" one of ${DETAILS.join(', ')}, "value" as they said it), "form" (another detail: phone, email, social links, the list of services, prices, reviews, photos of their work), "none" (what a ready-made page cannot do: a new kind of section, booking, a shop, animation, music, a chat). Kinds: ${ctx.shown.join(', ')}.
Return JSON: {"action": "", "kind": "", "key": "", "text": "", "colours": "", "subject": "", "field": "", "value": ""}`,
    `The wish: ${wish.slice(0, 500)}
Texts on the page (key: text):
${keys.map(k => `${k}: ${words[k]}`).join('\n')}`,
    { maxTokens: 200, temperature: 0, modelHint: 'copy' }
  )
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const action = s(out?.action)
  const kind = s(out?.kind)
  if (action === 'colours') return { action, ...(palettes.includes(s(out?.colours)) ? { colours: s(out?.colours) } : {}) }
  if (action === 'look') return { action }
  if ((action === 'section' || action === 'hide' || action === 'show') && isSectionKind(kind)) return { action, kind }
  if (action === 'photo') return { action, subject: photoSubject(s(out?.subject) || wish) }
  if (action === 'text' && (WORD_KEYS as string[]).includes(s(out?.key))) return { action, key: s(out?.key) as WordKey, ...(s(out?.text) ? { text: s(out?.text) } : {}) }
  if (action === 'detail' && (DETAILS as readonly string[]).includes(s(out?.field)) && s(out?.value)) return { action, field: s(out?.field) as DetailField, value: s(out?.value) }
  if (action === 'form' || action === 'none') return { action }
  return null
}

const done = (what: ChangeKind, label: string, ok: boolean, said: string, noted?: boolean): ChangeDone => ({ what, label, ok, said, ...(noted ? { noted } : {}) })

/** What a route changes, in the call's words; null for one that changes nothing on the page. */
export function routeTag(route: Route): { what: ChangeKind; label: string } | null {
  switch (route.action) {
    case 'colours':
      return { what: 'look', label: 'the colours' }
    case 'look':
      return { what: 'look', label: 'the look' }
    case 'section':
    case 'hide':
    case 'show':
      return { what: 'section', label: SECTION_NAMES[route.kind] }
    case 'photo':
      return { what: 'photo', label: 'the opening photo' }
    case 'text':
      return { what: 'text', label: wordLabel(route.key) }
    case 'detail':
      return { what: 'detail', label: `the ${route.field}` }
    default:
      return null
  }
}
const fromDesign = (r: DesignResult, what: ChangeKind, label: string, said: string): ChangeDone => (r.ok ? done(what, label, true, said) : done(what, label, false, r.error))

/** The wish kept for a custom design: no ready-made design can do it. */
async function note(site: ShowcaseSiteRow, wish: string, from: WishFrom): Promise<ChangeDone> {
  const now = (await getShowcaseById(site.id)) ?? site
  const wishes = [...(now.content.wishes ?? []), { text: wish.slice(0, 300), at: new Date().toISOString(), from }]
  await updateShowcase(site.id, { content: cleanContent({ ...now.content, wishes }) })
  return done('section', 'your wish', false, 'That is not possible with the ready-made designs. Your wish is noted for a design made just for you.', true)
}

async function act(site: ShowcaseSiteRow, route: Route, wish: string, from: WishFrom, ctx: { design: string | null; look: string | null }, hooks: ChangeHooks): Promise<ChangeDone> {
  switch (route.action) {
    case 'colours': {
      if (!ctx.design || !ctx.look) return done('look', 'the colours', false, 'Pick a design first.')
      const sets = LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES]
      const now = recipeOf(await startShowcaseStudio(site.ownerId, site))?.colours
      const to = route.colours ?? sets[(sets.findIndex(p => p.id === now) + 1) % sets.length].id
      return fromDesign(await useDesign(site, ctx.design, { colours: to }), 'look', 'the colours', 'The colours are changed.')
    }
    case 'look': {
      // Another design than the one worn, in any of its colours.
      const avoid = ctx.design && ctx.look ? LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES].map(p => ({ design: ctx.design!, colours: p.id })) : []
      const next = pickDesign({ trade: siteTrade(site), has: whatItHas(site), wish, avoid, seed: `${site.id}:${wish}` })
      return fromDesign(await useDesign(site, next.design, { colours: next.colours }), 'look', 'the look', `The page now wears the ${showcaseDesign(next.design)?.name ?? 'new'} design.`)
    }
    case 'section':
      return fromDesign(await useSection(site, route.kind, 'next'), 'section', SECTION_NAMES[route.kind], `${cap(SECTION_NAMES[route.kind])} show another way.`)
    case 'hide':
    case 'show':
      return fromDesign(await showSection(site, route.kind, route.action === 'show'), 'section', SECTION_NAMES[route.kind], `${cap(SECTION_NAMES[route.kind])} ${route.action === 'show' ? 'show again' : 'are taken off the page'}.`)
    case 'photo':
      return changePhoto(site, route.subject)
    case 'text': {
      const label = wordLabel(route.key)
      const now = wordsView(site.content.words, site.business, siteTrade(site))[route.key]
      const text = route.text ?? (await siteFunded(site, () => rewriteWord(site, route.key, wish, now)))
      if (!text) return done('text', label, false, `${cap(label)} stays as it is: no new text fit it.`)
      return (await setWord(site, route.key, text)) ? { ...done('text', label, true, `${cap(label)} now says: ${text}`), key: route.key } : done('text', label, false, 'Your site could not be found.')
    }
    case 'detail': {
      const value = route.value.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX[route.field])
      const own = hooks.saveDetail ? await hooks.saveDetail(route.field, value) : null
      const saved = own ?? !!(await updateShowcase(site.id, { business: { ...site.business, [route.field]: value } as ShowcaseBusiness }))
      return saved ? done('detail', `the ${route.field}`, true, `The ${route.field} now reads: ${value}`) : done('detail', `the ${route.field}`, false, 'Your site could not be found.')
    }
    case 'form':
      return { ...done('detail', 'your details', false, 'That is one of your business details: it is changed in your details, at any time and for free.'), form: true }
    case 'none':
      return note(site, wish, from)
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "the headline", "the services heading", "the main button". */
export function wordLabel(key: WordKey): string {
  const named: Partial<Record<WordKey, string>> = { eyebrow: 'the words above the headline', headline: 'the headline', lead: 'the line under the headline', cta: 'the main button', cta2: 'the second button', footer_line: 'the footer line' }
  if (named[key]) return named[key]!
  const spec = wordSpec(key)
  return `the ${(spec?.section ?? 'page').replace(/_/g, ' ')} ${spec?.kind === 'title' ? 'heading' : 'text'}`
}

/** The worn design, its look and the sections the page shows and hides. */
async function contextOf(site: ShowcaseSiteRow) {
  const session = await startShowcaseStudio(site.ownerId, site)
  const recipe = recipeOf(session)
  const design = recipe ? showcaseDesign(recipe.id) : null
  const page = session.pages?.[SHOWCASE_PAGE_KEY]
  const shown = (page?.order ?? []).map(id => versionOf(page!.blocks[id])?.kind).filter((k): k is SectionKind => !!k)
  return { design: design?.id ?? null, look: design?.look ?? null, shown, hidden: recipe?.hide ?? [] }
}

/** A look they describe (the call's brief): the colours or the style it names, by rules only; false when it names neither. */
export async function styleSite(site: ShowcaseSiteRow, style: string): Promise<boolean> {
  const ctx = await contextOf(site)
  const route = routeByRules(style, ctx)
  if (route?.action !== 'colours' && route?.action !== 'look') return false
  // The look it names is worn already: that design stays.
  if (route.action === 'look' && STYLE_WORDS.find(([, re]) => re.test(style))?.[0] === ctx.look) return false
  return (await act(site, route, style, 'call', ctx, {})).ok
}

/** One wish done as far as a ready-made design can; what was really done comes back. */
export async function changeSite(site: ShowcaseSiteRow, wish: string, from: WishFrom = 'portal', hooks: ChangeHooks = {}): Promise<{ site: ShowcaseSiteRow; done: ChangeDone }> {
  const ctx = await contextOf(site)
  let result: ChangeDone
  try {
    const route = routeByRules(wish, ctx) ?? (await siteFunded(site, () => routeByModel(site, wish, ctx)))
    const tag = route && routeTag(route)
    if (tag) await hooks.started?.(tag.what, tag.label)
    result = route ? await act(site, route, wish, from, ctx, hooks) : done('text', 'your wish', false, 'That wish was not clear enough to change the page. Say it in other words.')
  } catch (err) {
    if (err instanceof StudioBudgetError) result = done('text', 'the texts', false, 'The AI for this site is used up. Texts can still be changed in the dashboard, for free.')
    else if (err instanceof StudioAiDownError) result = done('text', 'the texts', false, 'The AI is not available right now. Try again in a little while.')
    else throw err
  }
  return { site: (await getShowcaseById(site.id)) ?? site, done: result }
}
