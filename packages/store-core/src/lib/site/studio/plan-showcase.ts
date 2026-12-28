import { SHOWCASE_PAGE_KEY } from '../../showcase/types'
import { askJson, orNull, rng, shuffle, studioBudgetLeft } from './ai'
import { factsText, shownFacts } from './facts'
import { partsFor } from './library'
import { aBusiness, placeOf } from './place'
import { assignParts, fallbackSections, fillRhythm, LAYOUTS, mustFor, readSections, SHOWCASE } from './plan'
import type { PlannedPage, PlannedSection, StudioBrief, StudioPlan } from './types'

// A Showcase's one page, planned by one set of rules for its first design and for every one after it (details that came
// later in a call, the owner's "design again"), with the pieces it never goes without added where the planner left one out.

export const SHOWCASE_APPROACHES = [
  { id: 'portfolio', name: 'Portfolio', description: 'The work leads: big pictures early, words kept short.' },
  { id: 'trusted', name: 'Trusted', description: 'Proof first: the numbers and what clients say come right after the hero.' },
  { id: 'personal', name: 'Personal', description: 'The person behind the business leads: their story, then the work and services.' },
  { id: 'practical', name: 'Practical', description: 'Services and how to book up front; getting in touch is never more than a tap away.' },
  { id: 'local', name: 'Local favourite', description: 'Warm and neighbourly: hours, address and a call button stay close.' },
] as const

const SPEC = SHOWCASE[0]
const [FEWEST, MOST] = SPEC.sections
type Draft = Omit<PlannedSection, 'id'>
type Rand = () => number

/** The planner's answer; `was` is the page this one replaces. */
async function ask(b: StudioBrief, r: Rand, approach: string, was?: PlannedPage): Promise<Record<string, unknown> | null> {
  if (studioBudgetLeft() <= 0) return null
  return askJson(
    `You plan a one-page website for ${aBusiness(placeOf(b))}, section by section, top to bottom. Every page you plan is different: choose the sections, their mix and order for THIS business, not a standard template.
${approach}
Each section: {"label": 2-4 plain words the owner reads (not a component name), "intent": what it shows and why, specific to this business, "layout": its composition (vary it: no two neighbours alike), "parts": library components it uses}.
Start with the header (the name or logo, links to the sections below, a call or WhatsApp button), then the opening, which holds <BusinessPicture>, and end with the footer; one section near the end is for getting in touch and holds <LeadForm>. A section built only on services, work, reviews, numbers or questions shows only once the business has some.
Give every section a rhythm so the page has a pulse: "rhythm": {"tone": "light"|"tinted"|"dark"|"brand" (the band colour), "band": "full-bleed"|"contained", "image": "none"|"inset"|"full-bleed"|"rounded"|"overlay"|"collage" (how its picture sits), "emphasis": "airy"|"standard"|"dense" (how much room and weight it takes)}. Alternate tones so no two neighbours share one, keep dark and brand bands to two or three, open light or dark with a full-bleed picture, and end dark.${shownFacts(b.facts) ? ' The business has real numbers (given below): plan a Stats band holding <Stats> high on the page, and have the opening or the about section mention the Google rating in a line.' : ''}
Return JSON {"approach": id, "sections": [sections]}.`,
    `Business: ${b.storeName}. ${b.summary} What they do: ${b.category}. Clients: ${b.audience}. Voice: ${b.voice}. Mood: ${b.mood}.
${factsText(b.facts) ? `${factsText(b.facts)}\n` : ''}${b.references.length ? `Sites they like (patterns only): ${b.references.map(x => x.patterns.slice(0, 8).join(', ')).join(' | ')}\n` : ''}${was ? `The page was: ${was.sections.map(s => `${s.label} (${s.layout})`).join('; ')}. Plan another: other sections between the opening and the footer, another order and other layouts.\n` : ''}Layout ideas to draw on: ${shuffle(r, LAYOUTS).slice(0, 8).join('; ')}.
${FEWEST}-${MOST} sections; must contain ${mustFor(SPEC).join(', ')}; ideas: ${SPEC.pool.flat().join(' / ')}; parts available: ${partsFor(SPEC.page).join(', ')}`,
    { maxTokens: 3000, temperature: was ? 1 : 0.9 }
  ).catch(orNull)
}

const holds = (s: Draft | undefined, ...parts: string[]) => !!s?.parts.some(p => parts.includes(p))
// What shows the page's picture, a list or the form is neither its header nor its footer.
const CONTENT = ['BusinessPicture', 'Services', 'Work', 'Stats', 'Testimonials', 'Faqs', 'LeadForm']
const HEADER = 0
const OPENING = 1
const CONTACT = SPEC.pool.length - 2
const FOOTER = SPEC.pool.length - 1
/** One section of the page's own ideas. */
const idea = (i: number, r: Rand): Draft => fallbackSections({ ...SPEC, sections: [1, 1], pool: [SPEC.pool[i]], parts: SPEC.parts && [SPEC.parts[i]] }, '', r)[0]

/** What a Showcase never goes without, in its place: the header, the opening with the page's picture, the way to get in touch, the footer. */
function framed(sections: Draft[], r: Rand): Draft[] {
  const out = [...sections]
  if (holds(out[0], ...CONTENT)) out.unshift(idea(HEADER, r))
  if (!out.slice(1, 3).some(s => holds(s, 'BusinessPicture'))) out.splice(1, 0, idea(OPENING, r))
  if (holds(out[out.length - 1], ...CONTENT)) out.push(idea(FOOTER, r))
  if (!out.some(s => holds(s, 'LeadForm'))) out.splice(-1, 0, idea(CONTACT, r))
  // Too many now: first those that stay hidden until the business adds work or reviews, then the last of the middle.
  while (out.length > MOST) {
    const middle = out.map((s, i) => ({ s, i })).filter(({ s, i }) => i > 2 && i < out.length - 1 && !holds(s, 'LeadForm', 'Stats', 'BusinessPicture'))
    const drop = middle.reverse().find(({ s }) => holds(s, 'Work', 'Testimonials')) ?? middle[0]
    if (!drop) break
    out.splice(drop.i, 1)
  }
  return out
}

/** A numbers band the facts call for: held by an existing Stats section, else added after the opening (or joined to the about section when the page is full). */
function withStatsBand(sections: Draft[]): Draft[] {
  if (sections.some(s => holds(s, 'Stats'))) return sections
  const band: Draft = { label: 'Why clients trust us', intent: 'A bold band with the real numbers: the Google rating, the reviews and the years running, drawn from the data', layout: 'a band in the brand colour with light text', parts: ['Stats'] }
  if (sections.length < MOST) return [...sections.slice(0, 2), band, ...sections.slice(2)]
  const at = Math.min(2, sections.length - 2)
  return sections.map((s, i) => (i === at ? { ...s, parts: [...s.parts, 'Stats'] } : s))
}

/** The page's sections from the planner's answer; the page's own ideas when it gave too few. */
export function sectionsOf(out: Record<string, unknown> | null, b: StudioBrief, approach: string, r: Rand): PlannedSection[] {
  let sections = readSections(out, r, SPEC).slice(0, MOST)
  if (sections.length < FEWEST) sections = fallbackSections(SPEC, approach, r)
  sections = framed(sections, r)
  if (shownFacts(b.facts)) sections = withStatsBand(sections)
  return assignParts(fillRhythm(sections, r), SPEC, SPEC.page).map((s, i) => ({ ...s, id: `s${i + 1}` }))
}

/** A Showcase's plan: its one page, with sections chosen for this business (the pool fills in when the AI can't). */
export async function planShowcase(b: StudioBrief): Promise<StudioPlan> {
  const r = rng(b.seed, 'plan:showcase')
  const candidates = shuffle(r, SHOWCASE_APPROACHES).slice(0, 3)
  const out = await ask(b, r, `Pick one approach from: ${candidates.map(c => `${c.id} (${c.description})`).join('; ')}.`)
  const approach = SHOWCASE_APPROACHES.find(a => a.id === out?.approach) ?? candidates[0]
  const page: PlannedPage = {
    key: SHOWCASE_PAGE_KEY,
    audience: 'store',
    page: SPEC.page,
    label: SPEC.label,
    optional: false,
    enabled: true,
    approach: approach.description,
    sections: sectionsOf(out, b, approach.id, r),
    required: mustFor(SPEC),
    minSections: FEWEST,
  }
  return { approach: { ...approach }, pages: [page], themed: [] }
}

/** The page planned again by the same rules, with a fresh seed so it comes out different. */
export async function replanShowcase(b: StudioBrief, current: StudioPlan, page: PlannedPage): Promise<PlannedPage> {
  const r = rng(b.seed ^ Date.now(), page.key)
  const out = await ask(b, r, `Its approach: ${current.approach.description}`, page)
  return { ...page, sections: sectionsOf(out, b, current.approach.id, r), minSections: FEWEST }
}
