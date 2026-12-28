import 'server-only'
import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import { cleanAnswers, showcaseBrief, showcasePictures, type DesignDirection, type StudioBrief } from '@/lib/site/studio'
import { customCtx, customDirections, customOpenings, customPlan, customRest, customWords, pageFor, type CustomAsk, type CustomOpeningMade, type CustomPlan } from '@/lib/site/studio/custom'
import { customChanges } from '@/lib/site/studio/custom-changes'
import { repairSection } from '@/lib/site/studio/custom-look'
import { needsOf } from '@/lib/site/themes/showcase/needs'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseContent, ShowcasePagePicture } from '@/lib/showcase/types'
import { workViews } from '@/lib/showcase/views'
import type { RevisionMade } from '@controller/lib/showcase-builder/revisions'
import { detailsAnswers, whatTheyDo } from '@controller/lib/showcase-builder/studio'
import { lookAt } from './look'
import type { CustomDesign, CustomLook, CustomOpening, CustomWishes } from './types'
import { photosFirst, wishesText } from './wishes'

// What makes a custom design (store-core lib/site/studio/custom.ts does the drawing): each phase runs inside the
// design's budget (money.ts), so every AI call is checked against what is left before it starts.

export interface OpeningsMade {
  openings: CustomOpening[]
  brief: unknown
  plan: unknown
  answers: Record<string, unknown>
}

export interface LookMade {
  /** The page after its repairs; null when nothing was repaired. */
  page: PageDoc | null
  look: CustomLook
}

/** What the round of changes leaves: the page, and the look, words and studio when they changed. */
export interface ChangesMade {
  page: PageDoc
  theme?: ThemeTokens
  content?: Partial<ShowcaseContent>
  studio?: RevisionMade['studio']
}

export interface Engine {
  /** The plan from the wishes and two clearly different openings. */
  openings(d: CustomDesign, site: ShowcaseSiteRow): Promise<OpeningsMade>
  /** The whole page in the chosen opening's style; at the budget's end the rest comes from the library. */
  rest(d: CustomDesign, site: ShowcaseSiteRow): Promise<RevisionMade>
  /** Measured, looked at, at most three sections repaired, looked at again. */
  look(d: CustomDesign, site: ShowcaseSiteRow): Promise<LookMade>
  /** The included round: up to three wishes at once. */
  changes(d: CustomDesign, site: ShowcaseSiteRow, wishes: string[]): Promise<ChangesMade>
}

/** Mood pictures drawn when the page would show none of the owner's own. */
const MOOD_PICTURES = 3

/** The wishes as the studio reads them. */
export const askOf = (w: CustomWishes): CustomAsk => ({ text: wishesText(w), looks: w.looks, colours: w.colours })

/** The studio's answers: the site's details, what they do, and the wishes (pages they like are read as references). */
export function answersOf(site: Pick<ShowcaseSiteRow, 'business' | 'content'>, w: CustomWishes): Record<string, unknown> {
  return cleanAnswers({ sell: whatTheyDo(site), ...detailsAnswers(site), notes: wishesText(w), references: w.likes, uiStyle: w.looks[0] ?? null }) as unknown as Record<string, unknown>
}

const openingOf = (m: CustomOpeningMade): CustomOpening => ({ name: m.name, idea: m.idea, look: m.look, words: m.words, direction: m.direction, theme: m.theme, page: m.page })

/**
 * The page's pictures: the owner's photos from the wishes first, then the site's own; when that leaves fewer than two
 * with the work photos, fresh mood pictures for this brief take the place of the old drawn or stock ones.
 */
export async function picturesFor(site: Pick<ShowcaseSiteRow, 'content'>, w: CustomWishes, b: StudioBrief): Promise<ShowcasePagePicture[] | null> {
  const was = site.content.pictures ?? []
  const all = photosFirst(was.filter(p => !p.sketch), w.photos)
  const own = all.filter(p => p.at !== undefined || (!p.ai && !p.credit))
  const moods = own.length + workViews(site.content).length >= 2 ? null : await showcasePictures(b, MOOD_PICTURES).catch(() => null)
  const next = moods?.pictures.length ? [...own, ...moods.pictures] : all
  return JSON.stringify(next) === JSON.stringify(was) ? null : next
}

async function openings(d: CustomDesign, site: ShowcaseSiteRow): Promise<OpeningsMade> {
  const answers = answersOf(site, d.wishes)
  const ask = askOf(d.wishes)
  const b = await showcaseBrief(answers)
  const cp = await customPlan(b, ask)
  const looks = await customDirections(b, ask, cp.concepts)
  const made = await customOpenings(b, cp, ask, looks, needsOf(site.business, site.content))
  return { openings: made.map(openingOf), brief: b, plan: cp, answers }
}

/** The chosen opening as the studio drew it, with its idea from the plan. */
function chosenOf(d: CustomDesign): { b: StudioBrief; cp: CustomPlan; chosen: CustomOpeningMade } {
  const b = d.custom.brief as StudioBrief | undefined
  const cp = d.custom.plan as CustomPlan | undefined
  const i = d.custom.chosen ?? -1
  const o = d.custom.openings?.[i]
  const c = cp?.concepts?.[i]
  if (!b || !cp?.plan?.pages?.length || !o?.page || !c) throw new Error('the design has no chosen opening')
  return { b, cp, chosen: { ...c, words: { ...c.words, ...o.words }, look: o.look ?? null, direction: o.direction as DesignDirection, theme: o.theme, page: o.page } }
}

async function rest(d: CustomDesign, site: ShowcaseSiteRow): Promise<RevisionMade> {
  const { b, cp, chosen } = chosenOf(d)
  const ask = askOf(d.wishes)
  const [page, words, pictures] = await Promise.all([
    customRest(b, cp, chosen, ask, needsOf(site.business, site.content)),
    customWords(b, pageFor(cp, chosen, ask), chosen, ask),
    picturesFor(site, d.wishes, b),
  ])
  if (!page.order.length) throw new Error('no section could be made')
  const trade = site.content.words?.trade
  const content: Partial<ShowcaseContent> = { words: { ...(trade ? { trade } : {}), ...words }, ...(pictures ? { pictures } : {}) }
  // The editor goes on from this page: its plan holds the idea, the wishes and the rule that every text is a word.
  const plan = { ...cp.plan, pages: [pageFor(cp, chosen, ask)] }
  return { page, theme: chosen.theme, business: {}, content, studio: { answers: d.custom.answers ?? {}, brief: b, plan, direction: chosen.direction } }
}

/** The look check (look.ts): sections are repaired in the chosen opening's look. */
async function look(d: CustomDesign, site: ShowcaseSiteRow): Promise<LookMade> {
  const { b, cp, chosen } = chosenOf(d)
  const plan = pageFor(cp, chosen, askOf(d.wishes))
  const ctx = customCtx(b, cp, plan, chosen.direction, chosen.look)
  return lookAt(d, site, (block, problems) => repairSection(ctx, plan, block, problems))
}

/** The included round (store-core custom-changes.ts): words, colours and at most three sections, in the design's look. */
async function changes(d: CustomDesign, site: ShowcaseSiteRow, wishes: string[]): Promise<ChangesMade> {
  const { b, cp, chosen } = chosenOf(d)
  if (!d.page) throw new Error('the design has no page')
  const plan = pageFor(cp, chosen, askOf(d.wishes))
  const direction = (d.studio?.direction as DesignDirection | undefined) ?? chosen.direction
  const words = d.content?.words ?? site.content.words ?? {}
  const made = await customChanges(customCtx(b, cp, plan, direction, chosen.look), plan, d.page, words, wishes)
  return {
    page: made.page,
    ...(made.theme ? { theme: made.theme } : {}),
    ...(made.words ? { content: { ...d.content, words: made.words } } : {}),
    ...(made.direction && d.studio ? { studio: { ...d.studio, direction: made.direction } } : {}),
  }
}

export const customEngine: Engine = { openings, rest, look, changes }
