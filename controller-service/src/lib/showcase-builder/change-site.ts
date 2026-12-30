import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import { askJson, StudioAiDownError, StudioBudgetError } from '@/lib/site/studio/ai'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseWish } from '@/lib/showcase/types'
import { WORD_KEYS, wordSpec, wordsView, type WordKey } from '@/lib/showcase/words'
import { isSectionKind, NEEDS, SECTION_KINDS, showcaseDesign, versionOf, versionsFor, type Need, type SectionKind } from '@/lib/site/themes/showcase'
import { LOOK_PALETTES } from '@/lib/site/themes/showcase/palettes'
import { siteFunded } from './budget'
import { CUSTOM_DESIGN, moveSection, recipeOf, refitDesign, setWord, showSection, siteTrade, chooseDesign, chooseSection, whatItHas, type DesignResult, type Place } from './design'
import { PALETTE_WORDS, STYLE_WORDS } from './look-words'
import { pickDesign, siteKind } from './pick'
import { customDesignOn } from '@controller/lib/showcase-custom/switch'
import { drawnIf, morePhotos, pageSources, photoWish, removePhoto } from './change-photo'
import { publicText } from '@/lib/showcase/public-text'
import { rewriteWord } from './write-words'
import { startShowcaseStudio } from './studio'

// One wish about a site, from a call or the portal, done as far as a ready-made design can: by rules first, else a
// small model routes it. Colours, another design, a section's version, adding, hiding, showing or moving one and the
// details cost nothing; a picture comes from the free photo libraries; a text is one small rewrite of just that text.
// What no design can do is kept on the site (content.wishes) and said honestly. The answer is what was done, and it
// says changed only for what the page shows; beside its English sentence goes a key with values for a page to say.

export type ChangeKind = 'photo' | 'text' | 'look' | 'section' | 'detail'
export type WishFrom = ShowcaseWish['from']

/** An answer's key: a page says it in the owner's language, else shows `said`. */
export type ChangeMessageKey =
  | 'pickDesign' | 'busy' | 'notDrawn' | 'noSuchDesign' | 'siteGone' | 'notPossible'
  | 'sectionNeeds' | 'sectionCannot' | 'sectionOnlyWay' | 'sectionShown' | 'sectionHidden' | 'sectionMoved' | 'alwaysShows' | 'notFit' | 'cannotMove'
  | 'coloursChanged' | 'designWorn' | 'textSame' | 'textSet' | 'textHidden' | 'detailSet' | 'inDetails' | 'unclear' | 'budget' | 'aiDown'
  | 'photoSubject' | 'photoOffline' | 'photoNew' | 'photoNone' | 'photoNotShown' | 'photoAbsent' | 'photoWork' | 'photoOut' | 'photosAdded' | 'photosNone'

/** Values: ids (section kinds, need ids, a word key, a detail field) or text as it is (a design's name, a text, a subject). */
export interface ChangeMessage {
  key: ChangeMessageKey
  values?: Record<string, string>
}

export interface ChangeDone {
  what: ChangeKind
  /** A few words: "the colours", "the services", "the headline". */
  label: string
  /** It shows on the page as said. */
  ok: boolean
  /** What was done (or why not), in plain words for the person. */
  said: string
  /** `said` as a key with its values. */
  message: ChangeMessage
  /** Kept for a custom design: no ready-made design can do it. */
  noted?: boolean
  /** One of the business details, changed where the details are. */
  form?: boolean
  /** The text a person set: a later run of the words keeps it. */
  key?: WordKey
  /** The page was drawn again: a live site's is published again. */
  drawn?: true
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
  | { action: 'move'; kind: SectionKind; to: Place }
  | { action: 'photo'; subject: string; remove?: true; more?: true }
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
  ['opening', /\b(opening(?! (?:hours?|times?))|hero|banner|top (?:part|section)|first (?:part|section))\b/i],
  ['footer', /\b(footer|bottom of the page)\b/i],
  ['header', /\b(header|top bar|navigation)\b/i],
]

const PLURAL: SectionKind[] = ['services', 'why', 'numbers', 'work', 'reviews', 'steps', 'questions']
const be = (k: SectionKind) => (PLURAL.includes(k) ? 'are' : 'is')

const HIDE = /\b(remove|hide|take (?:it |them )?(?:out|off|away)|delete|get rid of|no need for)\b|\b(?:don'?t|do not) (?:show|want|need)\b/i
// Words that name nothing but the section: a hide wish with any other word names one of its items (a review, a question).
const ONLY_SECTION = /\b(a|an|the|our|my|your|their|this|that|these|those|all|whole|entire|section|part|block|page|site|website|from|of|on|at|for|please|just|i|we|it|them|can|could|would|you|like|to|any|more|anymore|now|completely|altogether)\b/gi
// A photo wish that says what goes in the taken picture's place asks for another one.
const REPLACE = /\b(use|with|instead|replace|swap|put|show)\b/i
const SHOW = /\b(show|bring back|put back|add back|include)\b/i
const ADD = /\b(add|want|need|have)\b/i
const MOVE = /\b(move|put|place|shift|bring)\b/i
const BEFORE = /\b(above|before|ahead of|over)\b/i
const AFTER = /\b(below|after|under|beneath)\b/i
const OTHER = /\b(another|different|other|new|redo|switch|swap|change)\b/i
const PHOTO = /\b(photos?|pictures?|images?|pics?)\b/i
// More pictures, not another one at the top.
const MORE = /\b(more|extra|additional|several|few|some|lots of|add|put)\b[^.!?]*\b(photos|pictures|images|pics)\b/i
const LOOK = /\b(design|look|style|layout|theme)\b/i
const COLOUR = /\b(colou?rs?|shades?|palette)\b/i
// Quoted words; an apostrophe inside a word (it's) opens no quote.
const QUOTED = /(?:^|[\s:(])["“'‘]([^"“”]{2,160}?)["”'’](?=$|[\s.,!?;:)])/
const SAYS = /\b(headline|heading|title|tagline|line|text|button|wording)\b/i
const OPENING_WORDS = /\b(headline|heading|title|tagline|button)\b/i
const RESTYLE = /\b(differently|(?:another|different|other|new) (?:version|way|style|layout|look|design))\b/i
const MORE_WORDS = /\b(more|extra|additional|several|few|some|lots)\b/gi
const FILLER = /\b(a|an|the|of|to|for|with|in|on|our|my|their|your|use|put|change|new|another|different|please|photo|photos|picture|pictures|image|images|pic|pics|main|top|opening|instead|show|add|make|it|this|that)\b/gi

const kindIn = (wish: string) => KIND_WORDS.find(([, re]) => re.test(wish))?.[0]
const all = (re: RegExp) => new RegExp(re.source, 'gi')
// What a hide wish says besides the removal, the section and words that name nothing.
const besidesSection = (wish: string, kind: SectionKind) =>
  wish
    .replace(all(HIDE), ' ')
    .replace(all(KIND_WORDS.find(([k]) => k === kind)![1]), ' ')
    .replace(ONLY_SECTION, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
// The kinds a wish names, in the order it names them.
const kindsIn = (wish: string) =>
  KIND_WORDS.map(([k, re]) => ({ k, at: wish.search(re) }))
    .filter(x => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(x => x.k)

// Where a wish moves the section it names first: next to the second one it names, else up, down, first or last.
function placeIn(wish: string, kinds: SectionKind[]): Place | null {
  if (kinds[1] && BEFORE.test(wish)) return { before: kinds[1] }
  if (kinds[1] && AFTER.test(wish)) return { after: kinds[1] }
  if (!MOVE.test(wish)) return null
  if (/\b(top|first|start)\b/i.test(wish)) return 'first'
  if (/\b(bottom|last|end)\b/i.test(wish)) return 'last'
  if (/\b(up|higher|earlier)\b/i.test(wish)) return -1
  if (/\b(down|lower|later)\b/i.test(wish)) return 1
  return null
}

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
  if (PHOTO.test(wish) && (!kind || kind === 'opening')) {
    if (HIDE.test(wish) && !REPLACE.test(wish)) return { action: 'photo', subject: '', remove: true }
    if (!kind && MORE.test(wish)) return { action: 'photo', subject: photoSubject(wish.replace(MORE_WORDS, ' ')), more: true }
    return { action: 'photo', subject: photoSubject(wish.replace(all(HIDE), ' ')) }
  }
  if (kind) {
    // By rule a section comes off only when the wish names nothing but it; one of its items is the model's.
    if (HIDE.test(wish)) return besidesSection(wish, kind) ? null : { action: 'hide', kind }
    if (PHOTO.test(wish)) return null
    const kinds = kindsIn(wish)
    const to = placeIn(wish, kinds)
    if (to) return { action: 'move', kind: kinds[0], to }
    // One hidden comes back; one the page lacks is added.
    if ((SHOW.test(wish) && ctx.hidden.includes(kind)) || ((SHOW.test(wish) || ADD.test(wish)) && !ctx.shown.includes(kind))) return { action: 'show', kind }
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

async function routeByModel(site: ShowcaseSiteRow, wish: string, ctx: { look: string | null; shown: SectionKind[]; hidden: SectionKind[] }): Promise<Route | null> {
  const words = wordsView(site.content.words, site.business, siteTrade(site))
  const keys = WORD_KEYS.filter(k => ctx.shown.includes((wordSpec(k)?.section ?? 'opening') as SectionKind))
  const palettes = ctx.look ? LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES].map(p => p.id) : []
  const others = SECTION_KINDS.filter(k => !ctx.shown.includes(k) && !ctx.hidden.includes(k))
  const out = await askJson<Record<string, unknown>>(
    `You sort one wish about a one-page website into one action. Actions: "colours" (another colour set; "colours" one of: ${palettes.join(', ') || 'none'}), "look" (another design or style for the whole page), "section" (another version of one section on the page, "kind"), "hide" (take a whole section out, "kind"), "show" (bring a hidden section back or add one of the other kinds, "kind"), "move" (move a section, "kind"; "where" one of up, down, top, bottom, before, after; "other": the kind it goes before or after), "photo" (a new or other picture, "subject" in a few words; "subject" "none" when they want no picture), "text" (change one text, "key"; "text" only when they dictate the exact words), "detail" (a business detail: "field" one of ${DETAILS.join(', ')}, "value" as they said it), "form" (another detail: phone, email, social links, the list of services, prices, reviews, photos of their work; one service, review or question to add, change or take out), "none" (what a ready-made page cannot do: a kind of section not listed here, booking, a shop, animation, music, a chat). Kinds on the page: ${ctx.shown.join(', ')}. Hidden: ${ctx.hidden.join(', ') || 'none'}. Others it can add: ${others.join(', ') || 'none'}.
Return JSON: {"action": "", "kind": "", "where": "", "other": "", "key": "", "text": "", "colours": "", "subject": "", "field": "", "value": ""}`,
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
  if (action === 'move' && isSectionKind(kind)) {
    const where = s(out?.where)
    const other = s(out?.other)
    const side = isSectionKind(other) ? (where === 'before' ? { before: other } : where === 'after' ? { after: other } : null) : null
    const to: Place | null = where === 'up' ? -1 : where === 'down' ? 1 : where === 'top' ? 'first' : where === 'bottom' ? 'last' : side
    if (to) return { action, kind, to }
  }
  if (action === 'photo') return s(out?.subject).toLowerCase() === 'none' ? { action, subject: '', remove: true } : { action, subject: photoSubject(s(out?.subject) || wish), ...(MORE.test(wish) ? { more: true as const } : {}) }
  if (action === 'text' && (WORD_KEYS as string[]).includes(s(out?.key))) return { action, key: s(out?.key) as WordKey, ...(s(out?.text) ? { text: s(out?.text) } : {}) }
  if (action === 'detail' && (DETAILS as readonly string[]).includes(s(out?.field)) && s(out?.value)) return { action, field: s(out?.field) as DetailField, value: s(out?.value) }
  if (action === 'form' || action === 'none') return { action }
  return null
}

const done = (what: ChangeKind, label: string, ok: boolean, said: string, key: ChangeMessageKey, values?: Record<string, string>): ChangeDone => ({ what, label, ok, said, message: values ? { key, values } : { key } })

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
    case 'move':
      return { what: 'section', label: SECTION_NAMES[route.kind] }
    case 'photo':
      return { what: 'photo', label: route.more ? 'more photos' : 'the opening photo' }
    case 'text':
      return { what: 'text', label: wordLabel(route.key) }
    case 'detail':
      return { what: 'detail', label: `the ${route.field}` }
    default:
      return null
  }
}

// A design change refused: its key by the code design.ts gives it.
const CODE_KEYS = new Map<string, ChangeMessageKey>([['no_design', 'pickDesign'], ['running', 'busy'], ['not_drawn', 'notDrawn'], ['gone', 'siteGone'], ['no_such_design', 'noSuchDesign'], ['not_fit', 'notFit'], ['always_shows', 'alwaysShows'], ['cannot_move', 'cannotMove']])
const refused = (r: Extract<DesignResult, { ok: false }>, what: ChangeKind, label: string) => done(what, label, false, r.error, CODE_KEYS.get(r.code ?? '') ?? 'notDrawn')
// A design change that worked has drawn the page again.
const fromDesign = (r: DesignResult, what: ChangeKind, label: string, said: string, key: ChangeMessageKey, values?: Record<string, string>): ChangeDone =>
  r.ok ? drawnIf(done(what, label, true, said, key, values), true) : refused(r, what, label)

// The custom design is on sale (the switch showcase-custom/switch.ts reads): only then is a wish noted for it.

/** The wish kept on the site: no ready-made design can do it. */
async function note(site: ShowcaseSiteRow, wish: string, from: WishFrom): Promise<ChangeDone> {
  const now = (await getShowcaseById(site.id)) ?? site
  const wishes = [...(now.content.wishes ?? []), { text: wish.slice(0, 300), at: new Date().toISOString(), from }]
  await updateShowcase(site.id, { content: cleanContent({ ...now.content, wishes }) })
  const noted = customDesignOn() ? 'custom' : 'site'
  const kept = noted === 'custom' ? 'Your wish is noted for a design made just for you.' : 'Your wish is noted with your site.'
  return { ...done('section', 'your wish', false, `That is not possible with the ready-made designs. ${kept}`, 'notPossible', { noted }), noted: true }
}

type Look = Parameters<typeof versionsFor>[0]
const NEED_WORDS: Record<Need, string> = {
  photo: 'a photo',
  photos3: 'three photos',
  work3: 'three photos of the work',
  reviews2: 'two reviews',
  rating: 'a review with its stars',
  hours: 'the opening hours',
  map: 'the full address',
  prices: 'prices for most services',
  services3: 'three services',
  story: 'a story of the business',
  numbers2: 'two numbers',
}

// A section the site cannot fill yet, and what its plainest version needs.
function lacking(site: ShowcaseSiteRow, kind: SectionKind, look: Look | null): ChangeDone {
  const name = SECTION_NAMES[kind]
  const has = whatItHas(site)
  const plainest = look ? versionsFor(look, kind, NEEDS).sort((a, b) => a.needs.length - b.needs.length)[0] : undefined
  const missing = (plainest?.needs ?? []).filter(n => !has.includes(n))
  if (!missing.length) return done('section', name, false, `${cap(name)} cannot show on this page yet.`, 'sectionCannot', { section: kind })
  return done('section', name, false, `${cap(name)} can show once the site has ${missing.map(n => NEED_WORDS[n]).join(' and ')}.`, 'sectionNeeds', { section: kind, need: missing[0], need2: missing[1] ?? 'none' })
}

// Another version of a section on the page, or one the page lacks added in a version the site can fill; what the
// drawn page shows decides the answer.
async function addOrRedo(site: ShowcaseSiteRow, kind: SectionKind, ctx: { look: string | null; shown: SectionKind[] }, r?: DesignResult): Promise<ChangeDone> {
  const name = SECTION_NAMES[kind]
  const was = ctx.shown.includes(kind)
  const look = ctx.look as Look | null
  const fit = look ? versionsFor(look, kind, whatItHas(site)).length : 1
  if (!r && !fit) return lacking(site, kind, look)
  if (!r && was && fit < 2) return done('section', name, false, `${cap(name)} ${be(kind)} shown the only way this design has.`, 'sectionOnlyWay', { section: kind })
  const drawn = r ?? (await chooseSection(site, kind, 'next'))
  if (!drawn.ok) return refused(drawn, 'section', name)
  const page = drawn.session.pages?.[SHOWCASE_PAGE_KEY]
  if (!(page?.order ?? []).some(id => versionOf(page!.blocks[id])?.kind === kind)) return drawnIf(lacking(site, kind, look), true)
  const how = r ? 'again' : was ? 'other' : 'new'
  return drawnIf(done('section', name, true, `${cap(name)} ${be(kind)} ${r ? 'on the page again' : was ? 'shown another way' : 'on the page now'}.`, 'sectionShown', { section: kind, how }), true)
}

const placeWords = (to: Place) =>
  to === -1 ? 'one place higher' : to === 1 ? 'one place lower' : to === 'first' || to === 'last' ? to : 'before' in to ? `before ${SECTION_NAMES[to.before]}` : `after ${SECTION_NAMES[to.after]}`
const placeValues = (to: Place): Record<string, string> =>
  to === -1 ? { place: 'up' } : to === 1 ? { place: 'down' } : to === 'first' || to === 'last' ? { place: to } : 'before' in to ? { place: 'before', other: to.before } : { place: 'after', other: to.after }

// The words a section's source reads through <Words>: w.headline, under another name its render function gives them,
// or destructured ({ headline }).
function wordsRead(source: string): Set<string> {
  const read = new Set<string>()
  for (const m of source.matchAll(/<Words\s*>\s*\{\s*\(?\s*(?:([A-Za-z_]\w*)|\{([^}]*)\})/g)) {
    if (m[1]) for (const hit of source.matchAll(new RegExp(`\\b${m[1]}\\.(\\w+)`, 'g'))) read.add(hit[1])
    else for (const f of (m[2] ?? '').split(',')) read.add(f.split(/[:=]/)[0].trim())
  }
  return read
}
const wordShown = (page: PageDoc | undefined, key: WordKey) => pageSources(page).some(s => wordsRead(s).has(key))

async function act(site: ShowcaseSiteRow, route: Route, wish: string, from: WishFrom, ctx: Ctx, hooks: ChangeHooks): Promise<ChangeDone> {
  switch (route.action) {
    case 'colours': {
      if (!ctx.design || !ctx.look) return done('look', 'the colours', false, 'Pick a design first.', 'pickDesign')
      const sets = LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES]
      const now = recipeOf(await startShowcaseStudio(site.ownerId, site))?.colours
      const to = route.colours ?? sets[(sets.findIndex(p => p.id === now) + 1) % sets.length].id
      return fromDesign(await chooseDesign(site, ctx.design, { colours: to }), 'look', 'the colours', 'The colours are changed.', 'coloursChanged')
    }
    case 'look': {
      // Another design than the one worn, in any of its colours.
      const avoid = ctx.design && ctx.look ? LOOK_PALETTES[ctx.look as keyof typeof LOOK_PALETTES].map(p => ({ design: ctx.design!, colours: p.id })) : []
      const next = pickDesign({ trade: siteTrade(site, true), has: whatItHas(site), wish, kind: siteKind(site), avoid, seed: `${site.id}:${wish}` })
      const name = showcaseDesign(next.design)?.name ?? 'new'
      return fromDesign(await chooseDesign(site, next.design, { colours: next.colours }), 'look', 'the look', `The page now wears the ${name} design.`, 'designWorn', { design: name })
    }
    case 'section':
      return addOrRedo(site, route.kind, ctx)
    case 'show':
      return addOrRedo(site, route.kind, ctx, ctx.hidden.includes(route.kind) ? await showSection(site, route.kind, true) : undefined)
    case 'hide':
      return fromDesign(await showSection(site, route.kind, false), 'section', SECTION_NAMES[route.kind], `${cap(SECTION_NAMES[route.kind])} ${be(route.kind)} taken off the page.`, 'sectionHidden', { section: route.kind })
    case 'move':
      return fromDesign(await moveSection(site, route.kind, route.to), 'section', SECTION_NAMES[route.kind], `${cap(SECTION_NAMES[route.kind])} ${be(route.kind)} ${placeWords(route.to)} now.`, 'sectionMoved', { section: route.kind, ...placeValues(route.to) })
    case 'photo':
      return route.remove ? removePhoto(site) : route.more ? morePhotos(site, route.subject, ctx) : photoWish(site, route.subject, ctx)
    case 'text': {
      const label = wordLabel(route.key)
      // With no design worn the page may read no word at all: nothing is written or saved.
      if (!ctx.design && !ctx.custom) return done('text', label, false, 'Pick a design first.', 'pickDesign')
      const section = wordSpec(route.key)?.section
      const of = { word: route.key, ...(section ? { section } : {}) }
      const now = wordsView(site.content.words, site.business, siteTrade(site))[route.key]
      const text = route.text ?? (await siteFunded(site, () => rewriteWord(site, route.key, wish, now)))
      if (!text) return done('text', label, false, `${cap(label)} stays as it is: no new text fit it.`, 'textSame', of)
      // A text they said word for word is theirs: writing the texts again keeps it.
      const saved = await setWord(site, route.key, text, { typed: route.text !== undefined })
      if (!saved) return done('text', label, false, 'Your site could not be found.', 'siteGone')
      // As saved (cut to fit its place); changed only where a section of the page reads it, else kept for one that does.
      const says = saved.content.words?.[route.key] || text
      const shown = wordShown(ctx.page, route.key)
      const said = shown ? `${cap(label)} now says: ${says}` : `${cap(label)} now says: ${says}${/[.!?]$/.test(says) ? '' : '.'} It shows once the page has a place for it.`
      return { ...done('text', label, shown, said, shown ? 'textSet' : 'textHidden', { ...of, text: says }), key: route.key }
    }
    case 'detail': {
      const label = `the ${route.field}`
      const value = route.value.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX[route.field])
      const own = hooks.saveDetail ? await hooks.saveDetail(route.field, value) : null
      // On the business as it is now, not as it was before the wish was read.
      const saved = own ?? !!(await updateShowcase(site.id, { business: { ...((await getShowcaseById(site.id)) ?? site).business, [route.field]: value } as ShowcaseBusiness }))
      if (!saved) return done('detail', label, false, 'Your site could not be found.', 'siteGone')
      // A section that needs this detail (the hours, the address) may fit now: the worn design is drawn again.
      const drawn = !!ctx.design && (await refitDesign((await getShowcaseById(site.id)) ?? site))
      return drawnIf(done('detail', label, true, `The ${route.field} now reads: ${value}`, 'detailSet', { field: route.field, value }), drawn)
    }
    case 'form':
      return { ...done('detail', 'your details', false, 'That is one of your business details: it is changed in your details, at any time and for free.', 'inDetails'), form: true }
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

/** The worn ready-made design and its look, or a paid custom one; the page, and the sections it shows and hides. */
async function contextOf(site: ShowcaseSiteRow) {
  const session = await startShowcaseStudio(site.ownerId, site)
  const recipe = recipeOf(session)
  const design = recipe ? showcaseDesign(recipe.id) : null
  const page = session.pages?.[SHOWCASE_PAGE_KEY]
  const shown = (page?.order ?? []).map(id => versionOf(page!.blocks[id])?.kind).filter((k): k is SectionKind => !!k)
  return { design: design?.id ?? null, look: design?.look ?? null, custom: !!recipe?.id.startsWith(CUSTOM_DESIGN), page, shown, hidden: recipe?.hide ?? [] }
}
type Ctx = Awaited<ReturnType<typeof contextOf>>

/** A look they describe (the call's brief): the colours or the style it names, by rules only; false when it names neither. */
export async function styleSite(site: ShowcaseSiteRow, style: string): Promise<boolean> {
  const ctx = await contextOf(site)
  const route = routeByRules(style, ctx)
  if (route?.action !== 'colours' && route?.action !== 'look') return false
  // The look it names is worn already: that design stays.
  if (route.action === 'look' && STYLE_WORDS.find(([, re]) => re.test(style))?.[0] === ctx.look) return false
  return (await act(site, route, style, 'call', ctx, {})).ok
}

/**
 * A route that never makes a wish or a remark about the job into the page's text: a detail or text keeps only what is
 * about the business, a call's wish is never the About text itself, and one asking for pictures gets pictures.
 */
export function publicRoute(route: Route, wish: string, from: WishFrom): Route {
  if (route.action !== 'detail' && !(route.action === 'text' && route.text !== undefined)) return route
  const said = publicText(route.action === 'detail' ? route.value : route.text)
  const asAbout = route.action === 'detail' && route.field === 'about' && from === 'call'
  if (said && !asAbout) return route.action === 'detail' ? { ...route, value: said } : { ...route, text: said }
  if (PHOTO.test(wish)) return { action: 'photo', subject: photoSubject(wish.replace(MORE_WORDS, ' ')), ...(MORE.test(wish) || !kindIn(wish) ? { more: true as const } : {}) }
  return { action: 'none' }
}

/** One wish done as far as a ready-made design can; what was really done comes back. */
export async function changeSite(site: ShowcaseSiteRow, wish: string, from: WishFrom = 'portal', hooks: ChangeHooks = {}): Promise<{ site: ShowcaseSiteRow; done: ChangeDone }> {
  const ctx = await contextOf(site)
  let result: ChangeDone
  try {
    const read = routeByRules(wish, ctx) ?? (await siteFunded(site, () => routeByModel(site, wish, ctx)))
    const route = read && publicRoute(read, wish, from)
    const tag = route && routeTag(route)
    if (tag) await hooks.started?.(tag.what, tag.label)
    result = route ? await act(site, route, wish, from, ctx, hooks) : done('text', 'your wish', false, 'That wish was not clear enough to change the page. Say it in other words.', 'unclear')
  } catch (err) {
    if (err instanceof StudioBudgetError) result = done('text', 'the texts', false, 'The AI for this site is used up. Texts can still be changed in the dashboard, for free.', 'budget')
    else if (err instanceof StudioAiDownError) result = done('text', 'the texts', false, 'The AI is not available right now. Try again in a little while.', 'aiDown')
    else throw err
  }
  return { site: (await getShowcaseById(site.id)) ?? site, done: result }
}
