// What a turn streams and stores: blocks converted to surfaces, each validated before it leaves.

import { drawnIn, type DrawRegion } from '@/lib/admin-agent/format'
import { toDisplayBlocks, type DisplayBlock } from './from-blocks'
import { isA2uiBlock, type A2uiBlock, type SurfaceOrigin } from './protocol'
import { validateSurface } from './validate'

/** `region`: the store's, so amounts and dates read in its currency and zone; India's when absent. */
export function checkedBlocks(blocks: unknown[], origin: SurfaceOrigin, sources?: string, region?: DrawRegion | null): { blocks: DisplayBlock[]; errors: string[] } {
  return drawnIn(region, () => checked(blocks, origin, sources))
}

function checked(blocks: unknown[], origin: SurfaceOrigin, sources?: string): { blocks: DisplayBlock[]; errors: string[] } {
  const errors: string[] = []
  const passes = (b: DisplayBlock) => {
    if (!isA2uiBlock(b)) return true
    const found = validateSurface(b.messages, { sources })
    errors.push(...found)
    return !found.length
  }

  const together = toDisplayBlocks(blocks, origin)
  if (together.every(passes)) return { blocks: together, errors }

  // One refused block must not hide the rest: draw them one by one.
  errors.length = 0
  const alone = blocks.flatMap(b => toDisplayBlocks([b], origin).filter(passes))
  if (origin === 'server' && errors.length) {
    console.warn('[a2ui] refused a surface:', errors.slice(0, 3).join(' | '))
    alone.push(...toDisplayBlocks([{ type: 'text', weight: 'muted', value: 'Part of this result could not be shown.' }], 'server'))
  }
  return { blocks: alone, errors }
}

/** The preview a proposing tool returned, as surfaces to draw inside its confirmation card. */
export function previewBlocks(out: unknown, region?: DrawRegion | null): A2uiBlock[] {
  const o = (out ?? {}) as { ui_blocks?: unknown; uiBlocks?: unknown }
  const raw = o.ui_blocks ?? o.uiBlocks
  return Array.isArray(raw) ? checkedBlocks(raw, 'server', undefined, region).blocks.filter(isA2uiBlock) : []
}
