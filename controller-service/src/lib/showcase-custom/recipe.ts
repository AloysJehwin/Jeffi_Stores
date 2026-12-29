import type { StudioSession } from '@controller/lib/site-studio/sessions'
import type { CustomDesign } from './types'

// A custom design as the design list wears it: the recipe 'custom:<revision id>' on the studio's direction, as
// showcase-builder/design.ts (CUSTOM_DESIGN, drawCustom) writes and reads it.

export const OWN_DESIGN = 'custom:'
export const ownDesignId = (d: Pick<CustomDesign, 'id'>) => `${OWN_DESIGN}${d.id}`

/** The recipe the studio wears (its direction's design), or null. */
export function recipeIdOf(s: Pick<StudioSession, 'direction'> | null | undefined): string | null {
  const id = (s?.direction as { design?: { id?: unknown } } | null | undefined)?.design?.id
  return typeof id === 'string' && id ? id : null
}

/** The revision id in a custom recipe, or null. */
export const ownIdOf = (recipeId: string | null): string | null => (recipeId?.startsWith(OWN_DESIGN) ? recipeId.slice(OWN_DESIGN.length) || null : null)

/** A custom design's own direction, wearing its recipe. */
export function withOwnRecipe(direction: unknown, d: Pick<CustomDesign, 'id'>): Record<string, unknown> {
  const own = direction && typeof direction === 'object' ? (direction as Record<string, unknown>) : {}
  return { ...own, design: { id: ownDesignId(d), colours: '' } }
}
