import type { GroupColor, NodeGroup } from '@controller/lib/outreach/workflows/types'

interface GroupStyle {
  /** The light fill inside the frame. */
  fill: string
  border: string
  header: string
  text: string
  swatch: string
  /** For the minimap, which takes a colour, not a class. */
  tint: string
}

// Written out in full: Tailwind only emits classes it can read.
export const GROUP_STYLES: Record<GroupColor, GroupStyle> = {
  violet: { fill: 'bg-violet-500/5', border: 'border-violet-400/60 dark:border-violet-500/50', header: 'bg-violet-500/10 border-violet-400/40', text: 'text-violet-700 dark:text-violet-300', swatch: 'bg-violet-500', tint: 'rgba(139,92,246,0.15)' },
  blue: { fill: 'bg-blue-500/5', border: 'border-blue-400/60 dark:border-blue-500/50', header: 'bg-blue-500/10 border-blue-400/40', text: 'text-blue-700 dark:text-blue-300', swatch: 'bg-blue-500', tint: 'rgba(59,130,246,0.15)' },
  emerald: { fill: 'bg-emerald-500/5', border: 'border-emerald-400/60 dark:border-emerald-500/50', header: 'bg-emerald-500/10 border-emerald-400/40', text: 'text-emerald-700 dark:text-emerald-300', swatch: 'bg-emerald-500', tint: 'rgba(16,185,129,0.15)' },
  amber: { fill: 'bg-amber-500/5', border: 'border-amber-400/60 dark:border-amber-500/50', header: 'bg-amber-500/10 border-amber-400/40', text: 'text-amber-700 dark:text-amber-300', swatch: 'bg-amber-500', tint: 'rgba(245,158,11,0.15)' },
  rose: { fill: 'bg-rose-500/5', border: 'border-rose-400/60 dark:border-rose-500/50', header: 'bg-rose-500/10 border-rose-400/40', text: 'text-rose-700 dark:text-rose-300', swatch: 'bg-rose-500', tint: 'rgba(244,63,94,0.15)' },
  slate: { fill: 'bg-slate-500/5', border: 'border-slate-400/60 dark:border-slate-500/50', header: 'bg-slate-500/10 border-slate-400/40', text: 'text-slate-700 dark:text-slate-300', swatch: 'bg-slate-500', tint: 'rgba(100,116,139,0.15)' },
}

export const groupStyle = (g: Pick<NodeGroup, 'color'> | undefined): GroupStyle => GROUP_STYLES[g?.color ?? 'violet'] ?? GROUP_STYLES.violet
