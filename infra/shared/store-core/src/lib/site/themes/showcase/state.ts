import type { UiStyleId } from '../../studio/ui-styles'
import { WORD_KEYS, fitWord, wordSpec, type WordKey } from '@/lib/showcase/words'
import { isSectionKind, type SectionKind } from './types'

// The portal's design step and the studio's Showcase design route (api/(ecom)/ecom/onboard/studio/showcase) talk in
// these shapes: what the step shows of a site's page, and what it may ask. Every action but `write` and `change` runs
// without AI and at once.

export interface DesignSectionState {
  kind: SectionKind
  /** Its block on the page: the preview marks it when its row is chosen. */
  block: string
  /** The version it is drawn from (`glass/opening.photo`). */
  version: string
  /** The version's label, as the owner sees it. */
  label: string
  hidden: boolean
  /** Other versions of this look and kind the business can fill: "Another version" shows only when there is one. */
  others: number
  /** The words its version shows (wordsOfVersion), for the texts under it. */
  words: WordKey[]
}

export interface DesignChoice {
  id: string
  name: string
  look: UiStyleId
  /** The business has what the design needs to look as meant. */
  fits: boolean
  /** The site's own paid design (showcase-custom): "Your own design", with the day it was made when there are several. */
  own?: { at: string | null }
}

export interface ColourChoice {
  id: string
  name: string
  primary: string
  accent: string
}

export interface ShowcaseDesignState {
  /** The design and colour set the page wears; null until the first is used. */
  design: { id: string; colours: string } | null
  /** The page's sections in order, hidden ones included. */
  sections: DesignSectionState[]
  /** Every word as the page shows it: written, or the neutral text of the business's trade. */
  words: Record<WordKey, string>
  /** The words the owner or the AI wrote; the others are neutral texts. */
  written: WordKey[]
  /** The designs to offer, the worn one first, then the best fits. */
  designs: DesignChoice[]
  /** The worn look's colour sets. */
  colours: ColourChoice[]
  /** What the preview frame draws: /onboard/studio/preview/<session>/<page>. */
  preview: { session: string; page: string }
  /** AI is left in the site's budget: "Write it for me" and "Say what to change" show only then. */
  ai: boolean
  /** The site is live: texts changed here show to visitors at once, the rest waits for Publish. */
  live?: boolean
  /** After "Write it for me": how many texts it wrote. */
  wrote?: number
}

export type ShowcaseDesignAction =
  | { action: 'start' }
  | { action: 'design'; design: string; colours?: string }
  | { action: 'section'; kind: SectionKind; version: string }
  | { action: 'hide' | 'show'; kind: SectionKind }
  | { action: 'move'; kind: SectionKind; by: -1 | 1 }
  | { action: 'word'; key: WordKey; text: string }
  | { action: 'write'; notes?: string; fresh?: true }
  | { action: 'change'; wish: string }

const NOTES_MAX = 500
const ID = /^[a-z0-9][a-z0-9./-]{0,80}$/
// The site's own paid design: 'custom:' and its revision's uuid (showcase-custom/recipe.ts ownDesignId).
const OWN_ID = /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null)

/** A request's body as an action, or null: ids are shaped, a word fits its length, free text is trimmed and capped. */
export function designAction(body: unknown): ShowcaseDesignAction | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  switch (b.action) {
    case 'start':
      return { action: 'start' }
    case 'design': {
      const design = id(b.design) ?? (typeof b.design === 'string' && OWN_ID.test(b.design) ? b.design : null)
      if (!design) return null
      const colours = id(b.colours)
      return colours ? { action: 'design', design, colours } : { action: 'design', design }
    }
    case 'section': {
      const version = b.version === 'next' ? 'next' : id(b.version)
      return isSectionKind(b.kind) && version ? { action: 'section', kind: b.kind, version } : null
    }
    case 'hide':
    case 'show':
      return isSectionKind(b.kind) ? { action: b.action, kind: b.kind } : null
    case 'move':
      return isSectionKind(b.kind) && (b.by === 1 || b.by === -1) ? { action: 'move', kind: b.kind, by: b.by } : null
    case 'word': {
      const spec = wordSpec(str(b.key))
      return spec && typeof b.text === 'string' ? { action: 'word', key: spec.key, text: fitWord(b.text, spec.max) } : null
    }
    case 'write': {
      const notes = str(b.notes).trim().slice(0, NOTES_MAX)
      // `fresh`: every text is written and the owner said to write them again.
      return { action: 'write', ...(notes ? { notes } : {}), ...(b.fresh === true ? { fresh: true as const } : {}) }
    }
    case 'change': {
      const wish = str(b.wish).trim().slice(0, NOTES_MAX)
      return wish ? { action: 'change', wish } : null
    }
  }
  return null
}

const WORD_USE = /\bw\.([a-z0-9_]+)\b/g
const KEYS = new Set<string>(WORD_KEYS)

/** The words a version's source shows, in the order they first appear (labels, nav and reach are not words). */
export function wordsOfVersion(source: string): WordKey[] {
  const seen = new Set<WordKey>()
  for (const m of source.matchAll(WORD_USE)) if (KEYS.has(m[1])) seen.add(m[1] as WordKey)
  return [...seen]
}
