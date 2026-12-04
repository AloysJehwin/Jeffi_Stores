import type { Tone } from '../kit/tones'

export { parseNumber, fmtINR, fmtQty, fmtPct, humanizeKind, arr, ENTITY_ROUTES } from '@/lib/admin-agent/format'

export type BlockTone = 'neutral' | 'info' | 'success' | 'warn' | 'danger'

export const KIT_TONE: Record<BlockTone, Tone> = {
  neutral: 'muted',
  info: 'blue',
  success: 'green',
  warn: 'amber',
  danger: 'red',
}

export const TEXT_TONE: Record<BlockTone, string> = {
  neutral: 'text-foreground',
  info: 'text-blue-700 dark:text-blue-400',
  success: 'text-green-700 dark:text-green-400',
  warn: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-600 dark:text-red-400',
}

export const toneOf = (t: unknown): BlockTone => (typeof t === 'string' && t in KIT_TONE ? (t as BlockTone) : 'neutral')
