import { normalizeTheme, topBlocks, type Block, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import { WORDS, type ShowcaseWords } from '../../showcase/words'
import { askJson } from './ai'
import { safeWords, withColours } from './custom'
import { tweakSection } from './generate'
import { wordsIn } from './place'
import type { DesignDirection, PlannedPage, StudioCtx } from './types'

// The custom design's included round of changes (controller lib/showcase-custom): up to three wishes at once, each met
// by the smallest change that does it: words (every text on the page is one), the colours, or at most three sections
// rewritten in the design's look.

export const MOST_SECTIONS = 3

/** No change of this page meets the wishes (a shop, bookings, another page): the owner says it in other words. */
export class NoChangeError extends Error {
  constructor() {
    super('the wishes ask for no change this page can make')
    this.name = 'NoChangeError'
  }
}

export interface ChangePlan {
  words: ShowcaseWords
  colours: string[]
  sections: { section: string; change: string }[]
}

export interface CustomChangesMade {
  page: PageDoc
  /** All the words after the changes; null when none changed. */
  words: ShowcaseWords | null
  /** The direction and theme in the new colours; null when they stay. */
  direction: DesignDirection | null
  theme: ThemeTokens | null
  /** Sections rewritten (block ids). */
  rewritten: string[]
}

const codeSections = (doc: PageDoc) =>
  topBlocks(doc)
    .filter(b => b.type === 'code_section' && !b.visibility?.hidden)
    .map(b => ({ id: b.id, label: String(b.props.label ?? 'Section').slice(0, 60) }))

/** What the AI is asked: the wishes, every word as it reads now, the sections and the colours. */
export function changesPrompt(wishes: string[], words: ShowcaseWords, sections: { id: string; label: string }[], colours: { primary?: string; accent?: string }, language: string): { system: string; user: string } {
  const now = words as Record<string, string | undefined>
  const list = WORDS.map(x => `- ${x.key} (${x.what}; at most ${x.max} characters): ${now[x.key] ? JSON.stringify(now[x.key]) : '(not used)'}`).join('\n')
  return {
    system: `You turn a business owner's wishes for their one-page website into the smallest changes that meet them.
Every text on the page (each heading, sentence and button) is one of the words listed: a wish about what the page says is met by new words, never by rewriting a section. A wish about colours is met by the colours. Only a wish about how a section looks or is laid out (bigger, smaller, a slider, a picture placed elsewhere, more space) needs that section rewritten: at most ${MOST_SECTIONS} sections in all.
Write the words ${language}, whatever language the wishes are in. Never state a fact the owner did not give (no number, price, time, rating, award or promise they did not write). Keep each word within its length. A wish this page cannot meet (a shop, bookings, another page, another language) gets nothing.
Return JSON {"words": {"<key>": "<new text>"}, "colours": ["#rrggbb for buttons and bands", "#rrggbb for the accent"], "sections": [{"section": "<section id>", "change": "<the change, as an instruction a web designer can follow>"}]}, leaving out what does not change.`,
    user: `The owner's wishes:
${wishes.map((w, i) => `${i + 1}. ${w.replace(/\s+/g, ' ').trim().slice(0, 300)}`).join('\n')}

The words as they read now:
${list}

The sections, top to bottom:
${sections.map(s => `- ${s.id} "${s.label}"`).join('\n')}

The colours now: buttons and bands ${colours.primary ?? 'unknown'}, accent ${colours.accent ?? 'unknown'}.`,
  }
}

/** The AI's plan, kept to the page's own words and sections; changes of one section said once. */
export function readChanges(raw: unknown, ids: ReadonlySet<string>): ChangePlan {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const colours = Array.isArray(o.colours) ? o.colours.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 2) : []
  const by = new Map<string, string[]>()
  for (const s of Array.isArray(o.sections) ? o.sections : []) {
    const x = (s ?? {}) as Record<string, unknown>
    const id = typeof x.section === 'string' ? x.section.trim() : ''
    const change = typeof x.change === 'string' ? x.change.replace(/\s+/g, ' ').trim().slice(0, 600) : ''
    if (ids.has(id) && change) by.set(id, [...(by.get(id) ?? []), change])
  }
  const sections = [...by].slice(0, MOST_SECTIONS).map(([section, changes]) => ({ section, change: changes.join(' ') }))
  return { words: safeWords(o.words), colours, sections }
}

/** The wishes met on the design's page; throws NoChangeError when none could be. */
export async function customChanges(ctx: StudioCtx, plan: PlannedPage, doc: PageDoc, words: ShowcaseWords, wishes: string[]): Promise<CustomChangesMade> {
  const sections = codeSections(doc)
  const ask = changesPrompt(wishes, words, sections, ctx.direction.theme, wordsIn(ctx.brief))
  const raw = await askJson(ask.system, ask.user, { maxTokens: 1500, temperature: 0.2 })
  if (!raw) throw new Error('the changes could not be planned')
  const p = readChanges(raw, new Set(sections.map(s => s.id)))
  const changed = Object.entries(p.words).filter(([k, v]) => (words as Record<string, unknown>)[k] !== v)
  const direction = p.colours.length ? withColours(ctx.direction, p.colours) : null
  const c = direction ? { ...ctx, direction } : ctx
  let page = doc
  const rewritten: string[] = []
  let spent: Error | null = null
  // One after another: each section reads the cache the one before wrote. The budget's end stops them; an outage is
  // the worker's to tell; a section that could not be rewritten stays as it is.
  for (const s of p.sections) {
    const block: Block | undefined = page.blocks[s.section]
    if (!block) continue
    try {
      const made = await tweakSection(c, block, s.change, plan)
      page = { ...page, blocks: { ...page.blocks, [made.id]: made } }
      rewritten.push(made.id)
    } catch (err) {
      const name = (err as Error)?.name
      if (name === 'StudioAiDownError') throw err
      if (name === 'StudioBudgetError') {
        spent = err as Error
        break
      }
    }
  }
  // Nothing changed because the money ran out is no reason to word the wishes again.
  if (!changed.length && !direction && !rewritten.length) throw spent ?? new NoChangeError()
  return {
    page,
    words: changed.length ? { ...words, ...Object.fromEntries(changed) } : null,
    direction,
    theme: direction ? normalizeTheme(direction.theme) : null,
    rewritten,
  }
}
