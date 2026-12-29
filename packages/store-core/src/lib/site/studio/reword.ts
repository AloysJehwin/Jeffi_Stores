import { wordy } from './script-check'

// The words of a page that already has its look, slot by slot: only what a visitor reads (headings, lines, button and
// link text, picture descriptions), as the page check reads them.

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

/** Words worth writing: a letter in them, not a stray symbol. */
export { wordy }
