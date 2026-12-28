import { askJson, orNull, StudioBudgetError } from './ai'
import { wordsIn } from './place'
import type { StudioBrief } from './types'

// The words of a page that already has its look, written for one business: only what a visitor reads changes
// (headings, lines, button and link text, picture descriptions); layout, colours, pictures and links stay, so a page
// someone has open does not jump. An outreach Showcase's full design is this pass over the sketch they saw.

export interface WordSlot {
  /** The literal's id in its section (codeLiterals). */
  id: string
  label: string
  value: string
  /** A value the page puts right before or after it ("b.name"), which the new words must read well beside. */
  before?: string
  after?: string
}

export interface WordSection {
  id: string
  label: string
  words: WordSlot[]
}

/** Per section id, the new text of each slot it changes. */
export type Rewording = Record<string, Record<string, string>>

const MAX_SLOTS = 160

/** Words worth writing: a letter in them, not a stray symbol. */
export const wordy = (s: string) => /\p{L}/u.test(s) && s.trim().length >= 2

const digitsOf = (s: string) => new Set(s.match(/\d+/g) ?? [])

/** New words fit a slot: about its length, no number it did not have (numbers come from the page's data), no address. */
export function fitsSlot(from: string, to: string, english: boolean): boolean {
  if (!wordy(to) || /https?:|www\.|@/i.test(to)) return false
  const had = digitsOf(from)
  if ([...digitsOf(to)].some(d => !had.has(d))) return false
  return to.length <= Math.min(600, Math.ceil(from.length * (english ? 2.2 : 3.5)) + 16)
}

const slotLine = (n: number, w: WordSlot) =>
  `${n}. (${w.label}${w.before ? `, after {${w.before}}` : ''}${w.after ? `, before {${w.after}}` : ''}) ${JSON.stringify(w.value)}`

/** The page's words written for the business, in its language; a slot whose answer does not fit is left out (it keeps its words). Throws when no answer came. */
export async function rewordPage(b: StudioBrief, sections: WordSection[], o: { notes?: string } = {}): Promise<Rewording> {
  const slots: { n: number; section: string; slot: WordSlot }[] = []
  for (const s of sections) for (const w of s.words) if (wordy(w.value) && slots.length < MAX_SLOTS) slots.push({ n: slots.length + 1, section: s.id, slot: w })
  if (!slots.length) return {}
  const english = !b.language
  const page = sections
    .map(s => {
      const mine = slots.filter(x => x.section === s.id)
      return mine.length ? `## ${s.label}\n${mine.map(x => slotLine(x.n, x.slot)).join('\n')}` : ''
    })
    .filter(Boolean)
    .join('\n\n')
  const out = await askJson<{ words?: Record<string, unknown> }>(
    `You write the words of a one-page website for one business. The page is designed and its owner has seen it: you change only its words, never its look. Each numbered line is one piece of text on the page (a heading, a line, a button or link, a small label, a picture description). Return new text for every number, written for this business: specific to its trade, its clients and its place, warm and plain, in the voice "${b.voice || 'warm and clear'}". Write ${wordsIn(b)}.
Rules: each piece keeps its job and about its length (a button stays a short action of one to four words, a heading one line, a label a label); the same button keeps the same words wherever it shows; {…} marks a value the page shows next to a piece (b.name is the business's name), so the piece must read naturally beside it; never state a number, year, price, rating, count, phone number, address or email (the page shows those from its data); never invent awards, clients, reviews or promises, and say nothing the details below do not support.
Return JSON: {"words": {"1": "new text", "2": "…"}}.`,
    `Business: ${b.storeName}
What they do: ${b.category}. ${b.summary}
Their clients: ${b.audience || '(not given)'}
${b.vocabulary?.length ? `Words their clients use: ${b.vocabulary.join(', ')}\n` : ''}${b.about ? `About them: ${b.about.slice(0, 600)}\n` : ''}${o.notes ? `Notes (what they asked for goes in where words can carry it): ${o.notes.slice(0, 800)}\n` : ''}
The page's words:
${page}`,
    { maxTokens: Math.min(7000, 400 + slots.length * (english ? 40 : 110)), temperature: 0.6 }
  ).catch(err => {
    if (err instanceof StudioBudgetError) throw err
    return orNull(err)
  })
  const got = out?.words && typeof out.words === 'object' ? out.words : null
  if (!got) throw new Error('no words came back')
  const res: Rewording = {}
  for (const x of slots) {
    const v = got[String(x.n)]
    const to = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
    if (!to || to === x.slot.value || !fitsSlot(x.slot.value, to, english)) continue
    const sec = (res[x.section] ??= {})
    sec[x.slot.id] = to
  }
  return res
}
