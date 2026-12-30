// Which engine translates a message. Pure; the server asks it per message once it knows what is up.
import { classifyText, needsTranslation, type TextClass } from './lang-detect'

export type Engine = 'skip' | 'free' | 'translit' | 'ai'
export interface EngineAvailability {
  /** The gateway's own machine translation. */
  free: boolean
  /** Romanised-to-native conversion beside it (IndicXlit). */
  translit: boolean
}

/**
 * Nothing to do when the reader already reads it. Native script and plain English go to the free engine, romanised
 * text through the transliterator first when both are up. Mixed text, and anything the free engine cannot take, go to
 * the AI engine, which is billed.
 */
export function chooseEngine(text: string, viewer: string, up: EngineAvailability, cls: TextClass = classifyText(text)): Engine {
  if (!needsTranslation(text, viewer, cls)) return 'skip'
  if (cls.kind === 'english' || cls.kind === 'native') return up.free ? 'free' : 'ai'
  if (cls.kind === 'romanised') return up.free && up.translit ? 'translit' : 'ai'
  return 'ai'
}
