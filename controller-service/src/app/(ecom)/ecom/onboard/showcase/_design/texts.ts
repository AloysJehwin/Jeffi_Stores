import type { WordKey } from '@/lib/showcase/words'
import type { ShowcaseDesignAction, ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import { StudioError } from '../../_studio/api'

// The Texts tab's two helpers: "Write it for me" refused because every text is written (it asks before writing them
// again), and the Undo of the last text change, which writes the old texts back one word at a time.

/** Every text is written already: the owner is asked before they are written again. */
export const isAllWritten = (e: unknown) => e instanceof StudioError && e.code === 'all_written'

/** The texts that take the last change back: a word that was its neutral text goes back as '' (unwritten). */
export type TextUndo = Partial<Record<WordKey, string>>

/**
 * What undoes `action`: the one word saved, or every word "Write it for me" wrote when it wrote nothing else (service
 * texts and questions cannot go back through a word). Null when nothing can be taken back.
 */
export function undoOf(action: ShowcaseDesignAction, before: ShowcaseDesignState | null, after: ShowcaseDesignState): TextUndo | null {
  if (!before || (action.action !== 'word' && action.action !== 'write')) return null
  const had = new Set(before.written)
  const now = new Set(after.written)
  const old = (k: WordKey) => (had.has(k) ? (before.words[k] ?? '') : '')
  const changed = (Object.keys(after.words) as WordKey[]).filter(k => now.has(k) && (!had.has(k) || after.words[k] !== before.words[k]))
  if (action.action === 'word') return changed.includes(action.key) ? { [action.key]: old(action.key) } : null
  if (!changed.length || after.wrote !== changed.length) return null
  return Object.fromEntries(changed.map(k => [k, old(k)]))
}
