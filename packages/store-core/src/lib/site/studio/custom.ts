import { normalizeDoc, normalizeTheme, validateDoc, type Block, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import { saidAbroad } from '../abroad-words'
import { siteRegistry } from '../blocks'
import { compileSection } from '../code/compile'
import { versionsFor } from '../themes/showcase'
import { isSectionKind, SECTION_KINDS, type Need, type SectionKind } from '../themes/showcase/types'
import { makesClaim } from '../../showcase/starter'
import { SHOWCASE_PAGE_KEY } from '../../showcase/types'
import { cleanWords, WORDS, type ShowcaseWords } from '../../showcase/words'
import { askJson, clip, listOf, orNull, rng, shuffle, str } from './ai'
import { directions, fixColours } from './directions'
import { factsText } from './facts'
import { codeBlock, libraryStyles, showcaseSection } from './fallback'
import { generatePage, writeSections } from './generate'
import { partsFor } from './library'
import { aBusiness, placeOf, wordsIn } from './place'
import { LAYOUTS, mustFor, SHOWCASE } from './plan'
import { sectionsOf, SHOWCASE_APPROACHES } from './plan-showcase'
import type { DesignDirection, PlannedPage, PlannedSection, StudioBrief, StudioCtx, StudioPlan } from './types'
import { uiStyle, type UiStyleId } from './ui-styles'

// The custom design of a Showcase (controller lib/showcase-custom): a page made only for one business from its owner's
// wishes. The plan is built around the wishes and two clearly different ideas only this business could have; each idea
// gets its own look and its own opening, the owner chooses one, and the rest is written in that look with the opening
// kept as it is. The header, the map, the questions, the form and the footer come ready-made in the same colours when
// no wish concerns them. Every text is a word read through <Words>, so a later change of a word costs no section. The
// free ready-made designs are the bar it must clearly beat, never a pattern to copy.

/** What the owner asked for, as the studio reads it. */
export interface CustomAsk {
  /** The wishes in words, each part named (controller showcase-custom/wishes.ts wishesText). */
  text: string
  /** UI style ids they tapped, at most two. */
  looks: string[]
  /** #rrggbb: the first for buttons and bands, the second the accent. */
  colours: string[]
}

/** One of the two ideas: its own opening section and the opening's words. */
export interface CustomConcept {
  name: string
  idea: string
  opening: { intent: string; layout: string }
  words: ShowcaseWords
}

/** The page planned for the wishes, the two ideas, and which sections the library may give. */
export interface CustomPlan {
  plan: StudioPlan
  concepts: CustomConcept[]
  /** Index of the opening section. */
  opening: number
  /** What each section is for, where known. */
  kinds: (SectionKind | null)[]
  /** Sections a ready-made one stands for: no wish concerns them. */
  library: number[]
}

/** An opening as drawn for the choice. */
export interface CustomOpeningMade extends CustomConcept {
  /** The UI style it is drawn in, when the owner picked one. */
  look: string | null
  direction: DesignDirection
  theme: ThemeTokens
  /** The header and the opening section, in that order. */
  page: PageDoc
}

const SPEC = SHOWCASE[0]
const [FEWEST, MOST] = SPEC.sections
const OPENING_WORDS = ['eyebrow', 'headline', 'lead', 'cta', 'cta2'] as const
/** The first section the AI writes for a look goes alone this long at most, so that the others read the look's system text from Claude's prompt cache. */
const HOLD_FIRST_MS = 15_000
/** Kinds the library may stand for when no wish concerns them. */
export const LIBRARY_KINDS: readonly SectionKind[] = ['header', 'visit', 'questions', 'contact', 'footer']
const BY_PART: [string, SectionKind][] = [
  ['BusinessPicture', 'opening'],
  ['LeadForm', 'contact'],
  ['Faqs', 'questions'],
  ['Services', 'services'],
  ['Work', 'work'],
  ['Testimonials', 'reviews'],
  ['Stats', 'numbers'],
]

const bySection = new Map<string, string[]>()
for (const x of WORDS) bySection.set(x.section, [...(bySection.get(x.section) ?? []), x.key])
const WORD_LIST = [...bySection].map(([section, keys]) => `${section}: ${keys.join(', ')}`).join('; ')
const flat = (s: unknown) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]/g, '') : '')

/** Words as written, without one that states a fact nobody gave (a number, a price, a boast). */
export function safeWords(raw: unknown): ShowcaseWords {
  const words = cleanWords(raw)
  for (const [k, v] of Object.entries(words)) if (k !== 'trade' && typeof v === 'string' && makesClaim(v)) delete words[k as keyof ShowcaseWords]
  return words
}

function conceptOf(o: unknown, base: PlannedSection | undefined): CustomConcept | null {
  if (!o || typeof o !== 'object') return null
  const x = o as Record<string, unknown>
  const idea = clip(x.idea, 240)
  if (!idea) return null
  const words = safeWords(x.words)
  const first = Object.fromEntries(OPENING_WORDS.filter(k => words[k]).map(k => [k, words[k]])) as ShowcaseWords
  const op = (x.opening && typeof x.opening === 'object' ? x.opening : {}) as Record<string, unknown>
  return {
    name: clip(x.name, 40, 'Idea'),
    idea,
    opening: { intent: str(op.intent, 300, base?.intent ?? ''), layout: str(op.layout, 160, base?.layout ?? '') },
    words: first,
  }
}

/** What a section is for: the planner's word, else its place and parts. */
function kindOf(s: PlannedSection, i: number, n: number, said: unknown): SectionKind | null {
  if (i === 0) return 'header'
  if (i === n - 1) return 'footer'
  if (isSectionKind(said) && said !== 'header' && said !== 'footer') return said
  return BY_PART.find(([part]) => s.parts.includes(part))?.[1] ?? null
}

/**
 * The page planned from the wishes, with two clearly different ideas for it, each with its own opening. Throws when the
 * planner gives no plan with two ideas: a custom design is never made of stand-ins.
 */
export async function customPlan(b: StudioBrief, ask: CustomAsk): Promise<CustomPlan> {
  const r = rng(b.seed, 'plan:custom')
  const candidates = shuffle(r, SHOWCASE_APPROACHES).slice(0, 3)
  const out = await askJson(
    `You plan a one-page website made only for ${aBusiness(placeOf(b))}, from what its owner asked for. The business can have a free ready-made design; this page is the one they pay for, so it must clearly beat it: built around one idea only this business could have, and around what the owner wants the site to bring them.
First find two clearly different ideas for the page. An idea comes from THIS business (its craft, its place, its clients, its way of working), never a generic theme like "modern and clean": for a bakery "the day's bakes chalked up like the board by the oven", for a tailor "the page as a fitting, measured step by step". Both serve the owner's wishes; they differ in mood and in how the opening looks. Each idea has its own opening section, which holds <BusinessPicture>.
Then plan the page, section by section, top to bottom, for these wishes: each wish shows in a section, and nothing the owner said must not be on it appears. Pick one approach from: ${candidates.map(c => `${c.id} (${c.description})`).join('; ')}.
Each section: {"label": 2-4 plain words the owner reads (not a component name), "kind": one of ${SECTION_KINDS.join(', ')}, "intent": what it shows and why, for this business and these wishes, "layout": its composition (no two neighbours alike), "parts": library components it uses}.
Start with the header (the name or logo, links to the sections below, a call or WhatsApp button), then the opening, and end with the footer; one section near the end is for getting in touch and holds <LeadForm>. A section built only on services, work, reviews, numbers or questions shows only once the business has some.
Give every section a rhythm so the page has a pulse: "rhythm": {"tone": "light"|"tinted"|"dark"|"brand", "band": "full-bleed"|"contained", "image": "none"|"inset"|"full-bleed"|"rounded"|"overlay"|"collage", "emphasis": "airy"|"standard"|"dense"}. Alternate tones so no two neighbours share one, keep dark and brand bands to two or three, and end dark.
"wished": the kinds among ${LIBRARY_KINDS.join(', ')} that one of the owner's wishes concerns (the others come ready-made).
Each idea comes with its opening's words, ${wordsIn(b)}: {"eyebrow": at most 40 characters, "headline": at most 60, "lead": one or two sentences, at most 160, "cta": the main button to get in touch, at most 24, never naming the way, "cta2": a button to the services, at most 24}. No number, price, time, rating, award or promise the owner did not give.
Return JSON {"ideas": [{"name": 2-3 evocative words, "idea": one sentence, "opening": {"intent": what the opening shows, "layout": its composition}, "words": {...}}, {...}], "approach": id, "sections": [sections], "wished": [kinds]}.`,
    `Business: ${b.storeName}. ${b.summary} What they do: ${b.category}. Clients: ${b.audience}. Voice: ${b.voice}. Mood: ${b.mood}.
${factsText(b.facts) ? `${factsText(b.facts)}\n` : ''}What the owner asked for:
${ask.text || '(only the business itself)'}
${b.references.length ? `Sites they like (patterns only): ${b.references.map(x => x.patterns.slice(0, 8).join(', ')).join(' | ')}\n` : ''}Layout ideas to draw on: ${shuffle(r, LAYOUTS).slice(0, 8).join('; ')}.
${FEWEST}-${MOST} sections; must contain ${mustFor(SPEC).join(', ')}; ideas: ${SPEC.pool.flat().join(' / ')}; parts available: ${partsFor(SPEC.page).join(', ')}`,
    { maxTokens: 4000, temperature: 0.9 }
  ).catch(orNull)
  if (!out) throw new Error('the page could not be planned')
  const approach = SHOWCASE_APPROACHES.find(a => a.id === out.approach) ?? candidates[0]
  const sections = sectionsOf(out, b, approach.id, r)
  const opening = Math.max(1, sections.findIndex((s, i) => i > 0 && s.parts.includes('BusinessPicture')))
  const concepts = listOf(out, 'ideas', 'concepts')
    .map(x => conceptOf(x, sections[opening]))
    .filter((c): c is CustomConcept => !!c)
    .slice(0, 2)
  if (concepts.length < 2) throw new Error('the page was not planned with two ideas')
  const said = new Map(listOf(out, 'sections').map((x): [string, unknown] => [flat((x as Record<string, unknown>)?.label), (x as Record<string, unknown>)?.kind]))
  const kinds: (SectionKind | null)[] = sections.map((s, i) => (i === opening ? 'opening' : kindOf(s, i, sections.length, said.get(flat(s.label)))))
  const wished = new Set(listOf(out, 'wished').filter(isSectionKind))
  const library = kinds.flatMap((k, i) => (k && i !== opening && LIBRARY_KINDS.includes(k) && !wished.has(k) ? [i] : []))
  const page: PlannedPage = {
    key: SHOWCASE_PAGE_KEY,
    audience: 'store',
    page: SPEC.page,
    label: SPEC.label,
    optional: false,
    enabled: true,
    approach: approach.description,
    sections,
    required: mustFor(SPEC),
    minSections: FEWEST,
  }
  return { plan: { approach: { ...approach }, pages: [page], themed: [] }, concepts, opening, kinds, library }
}

/** The direction in the owner's colours, kept readable: the first for buttons and bands, the second the accent. */
export function withColours(d: DesignDirection, colours: string[]): DesignDirection {
  const hex = colours.filter(c => /^#[0-9a-f]{6}$/i.test(c))
  if (!hex.length) return d
  const fixed = fixColours({ primary: hex[0], accent: hex[1] ?? d.theme.accent, neutral: d.theme.neutral })
  return { ...d, theme: { ...d.theme, primary: fixed.primary, accent: hex[1] ? fixed.accent : d.theme.accent } }
}

/**
 * A look for each idea: one in each of two picked styles, two in one picked style, else two clearly different ones; in
 * the owner's colours when they gave some.
 */
export async function customDirections(b: StudioBrief, ask: CustomAsk, concepts: CustomConcept[]): Promise<{ direction: DesignDirection; look: string | null }[]> {
  const looks = ask.looks.filter(id => uiStyle(id)).slice(0, 2)
  const say = (cs: CustomConcept[]) =>
    [ask.colours.length ? `Their colours: ${ask.colours.join(', ')}` : '', ...cs.map((c, i) => `${cs.length > 1 ? `Direction ${i + 1}` : 'The direction'} is for the idea "${c.name}": ${c.idea}`)]
      .filter(Boolean)
      .join('. ')
  let out: { direction: DesignDirection; look: string | null }[]
  if (looks.length === 2) {
    const [first] = await directions({ ...b, uiStyle: looks[0] }, 1, { ask: say([concepts[0]]) })
    const [second] = await directions({ ...b, uiStyle: looks[1] }, 1, { ask: say([concepts[1]]), avoid: first ? [first] : [] })
    out = [
      { direction: first, look: looks[0] },
      { direction: second, look: looks[1] },
    ]
  } else {
    const look = looks[0] ?? null
    out = (await directions(look ? { ...b, uiStyle: look } : b, 2, { ask: say(concepts) })).map(direction => ({ direction, look }))
  }
  out = out.filter(x => x.direction).slice(0, 2)
  if (out.length < 2) throw new Error('two looks could not be made')
  return out.map(x => ({ ...x, direction: withColours(x.direction, ask.colours) }))
}

/** The styles whose ready-made sections fit this page: the picked look, else the nearest to the direction. */
function looksFor(b: StudioBrief, d: DesignDirection, look: string | null): UiStyleId[] {
  const ids = [look, ...libraryStyles({ uiStyle: look ?? b.uiStyle }, d)].filter((x): x is UiStyleId => !!x && !!uiStyle(x))
  return [...new Set(ids)]
}

/** The free designs' richest opening this business can fill, in the nearest look: the bar the opening must beat. */
export function barFor(b: StudioBrief, d: DesignDirection, look: string | null, has: readonly Need[]): string {
  for (const id of looksFor(b, d, look)) {
    const v = versionsFor(id, 'opening', has)[0]
    if (v)
      return `The free ready-made design opens like this. It is the bar: this opening must be clearly better and made for this business; never copy its layout or its classes.\n\`\`\`tsx\n${v.source.slice(0, 5000)}\n\`\`\``
  }
  return ''
}

/** A ready-made section of this kind in the page's look, in its colours; null when none fits the business. */
export async function readyMade(ctx: Pick<StudioCtx, 'brief' | 'direction'>, p: PlannedPage, index: number, kind: SectionKind | null, look: string | null, has: readonly Need[]): Promise<Block | null> {
  for (const id of kind ? looksFor(ctx.brief, ctx.direction, look) : []) {
    const v = versionsFor(id, kind as SectionKind, has)[0]
    if (!v) continue
    const source = ctx.brief.country ? saidAbroad(v.source) : v.source
    const r = await compileSection(source, { page: 'showcase' }).catch(() => null)
    if (r && r.ok) return codeBlock(v.label, source, r.section)
  }
  return showcaseSection(ctx, p, index, new Set()).catch(() => null)
}

/** The page's approach for the custom design: its idea, the owner's wishes and the rule that every text is a word. */
export function customApproach(page: PlannedPage, c: Pick<CustomConcept, 'name' | 'idea'>, ask: CustomAsk, bar = ''): string {
  return `${page.approach}
This page is made only for this business, around one idea that runs through every section: "${c.name}": ${c.idea}
What the owner asked for (follow it; leave out what they said must not be on it):
${ask.text || '(only the business itself)'}
Every heading, sentence and button text comes from <Words>{w => …}</Words>: in the opening w.eyebrow, w.headline, w.lead, w.cta and w.cta2; elsewhere the words of what the section is for (${WORD_LIST}); w.label.* for short labels, w.nav for the header's links, w.reach for the first way to reach them. Facts come only from their parts. Type no text of your own.${bar ? `\n${bar}` : ''}`
}

/** The planned page with this idea's opening in it. */
export function pageFor(cp: CustomPlan, c: CustomConcept, ask: CustomAsk, bar = ''): PlannedPage {
  const base = cp.plan.pages[0]
  const sections = base.sections.map((s, i) => (i === cp.opening ? { ...s, intent: c.opening.intent || s.intent, layout: c.opening.layout || s.layout } : s))
  return { ...base, sections, approach: customApproach(base, c, ask, bar) }
}

/** The studio context of a page in one look (the look check repairs sections in it too). */
export const customCtx = (b: StudioBrief, cp: CustomPlan, page: PlannedPage, direction: DesignDirection, look: string | null): StudioCtx => ({
  brief: look ? { ...b, uiStyle: look } : b,
  plan: { ...cp.plan, pages: [page] },
  direction,
})

/** The blocks as a page, as the page rules allow it; null when one of them was refused. */
function docOf(blocks: Block[]): PageDoc | null {
  const doc = normalizeDoc({ blocks: Object.fromEntries(blocks.map(x => [x.id, x])), order: blocks.map(x => x.id) })
  const v = validateDoc(doc, siteRegistry, { audience: 'store', surface: 'web', page: 'showcase' })
  return v.doc.order.length === blocks.length ? v.doc : null
}

/**
 * The two openings: each the header and its idea's opening section in its own look, the whole plan in view. The header
 * is ready-made unless a wish concerns it; an opening the AI could not write fails them both, and nothing is charged.
 */
export async function customOpenings(b: StudioBrief, cp: CustomPlan, ask: CustomAsk, looks: { direction: DesignDirection; look: string | null }[], has: readonly Need[]): Promise<CustomOpeningMade[]> {
  return Promise.all(
    cp.concepts.map(async (concept, i) => {
      const { direction, look } = looks[i]
      const page = pageFor(cp, concept, ask, barFor(b, direction, look, has))
      const ctx = customCtx(b, cp, page, direction, look)
      // The header is written only when a wish concerns it; either way the other one stands in when it fails.
      const own = !cp.library.includes(0)
      const [[opening, written], ready] = await Promise.all([writeSections(ctx, page, own ? [cp.opening, 0] : [cp.opening], HOLD_FIRST_MS), own ? null : readyMade(ctx, page, 0, 'header', look, has)])
      if (!opening) throw new Error(`the opening of "${concept.name}" could not be written`)
      const header = (own ? written : ready) ?? (own ? await readyMade(ctx, page, 0, 'header', look, has) : (await writeSections(ctx, page, [0]))[0])
      const doc = docOf(header ? [header, opening] : [opening])
      if (!doc) throw new Error(`the opening of "${concept.name}" could not be made`)
      return { ...concept, look, direction, theme: normalizeTheme(direction.theme), page: doc }
    })
  )
}

/** The rest of the page in the chosen opening's look: its header and opening kept, ready-made sections where the plan allows. */
export async function customRest(b: StudioBrief, cp: CustomPlan, chosen: Pick<CustomOpeningMade, 'name' | 'idea' | 'opening' | 'words' | 'look' | 'direction' | 'page'>, ask: CustomAsk, has: readonly Need[]): Promise<PageDoc> {
  const page = pageFor(cp, chosen, ask)
  const ctx = customCtx(b, cp, page, chosen.direction, chosen.look)
  const top = chosen.page.order.map(id => chosen.page.blocks[id]).filter(Boolean)
  const opening = top[top.length - 1]
  if (!opening) throw new Error('the chosen opening is not complete')
  const written = new Map<number, Block>([[cp.opening, opening]])
  if (top.length > 1) written.set(0, top[0])
  const ready = await Promise.all(cp.library.filter(i => i !== 0).map(async i => [i, await readyMade(ctx, page, i, cp.kinds[i] ?? null, chosen.look, has)] as const))
  for (const [i, block] of ready) if (block) written.set(i, block)
  return generatePage(ctx, page, () => {}, { written, holdFirstMs: HOLD_FIRST_MS })
}

/**
 * Every word of the page, for the business, its idea and the owner's wishes; the chosen opening's words stand. A word
 * that states a fact nobody gave is left out (the page says the trade's neutral word there).
 */
export async function customWords(b: StudioBrief, page: PlannedPage, c: Pick<CustomConcept, 'name' | 'idea' | 'words'>, ask: CustomAsk): Promise<ShowcaseWords> {
  const out = await askJson<{ words?: unknown }>(
    `You write the words of the one-page website of ${aBusiness(placeOf(b))}, made only for it around one idea. Every heading, sentence and button on the page is one of these words: write each for this business, its clients and the idea, ${wordsIn(b)}, specific and plain, never generic, no emoji.
Never state a fact you were not given: no number, price, time, year, rating, award, guarantee or promise. A button to get in touch never names the way (it may call, open WhatsApp, an email or the form).
Return JSON {"words": {key: text}} with every key: ${WORDS.map(x => `${x.key} (${x.what}; at most ${x.max} characters)`).join('; ')}.`,
    `Business: ${b.storeName}. ${b.summary} What they do: ${b.category}. Clients: ${b.audience}. Voice: ${b.voice}. Words their clients use: ${b.vocabulary.join(', ') || 'none given'}.
${b.about ? `${b.aboutFrom === 'drafted' ? 'About them, drafted (not their words)' : 'In their words'}: ${b.about.slice(0, 600)}\n` : ''}The idea: "${c.name}": ${c.idea}
What the owner asked for:
${ask.text || '(only the business itself)'}
The page's sections: ${page.sections.map(s => `${s.label}: ${s.intent}`).join(' | ')}
The opening's words, already chosen: ${JSON.stringify(c.words)}`,
    { maxTokens: 3000, temperature: 0.6 }
  ).catch(orNull)
  return { ...safeWords(out?.words), ...c.words }
}
