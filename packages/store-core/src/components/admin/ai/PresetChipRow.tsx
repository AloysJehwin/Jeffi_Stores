'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { fillPresetPrompt } from '@/lib/ai/art-direction'

export interface ChipPreset {
  kind: 'image' | 'video'
  feature?: string
  scenario: string
  prompt: string
  display_order?: number
  source?: 'default' | 'tenant'
}

interface Props {
  kind: 'image' | 'video'
  feature?: string
  /** What the picture is of (product or store name); fills the presets' {productName}. */
  subject?: string
  /** Fixed sample prompts (the controller's ecom ads); skips the store's preset route. */
  presets?: ChipPreset[]
  onPick: (prompt: string) => void
}

// Fetches merged preset prompts for the caller tenant and renders a horizontal
// rail-scrolling chip row. Clicking a chip fills the parent's textarea; no local
// state is persisted. Fails silently so the modal never breaks.
export default function PresetChipRow({ kind, feature, subject, presets: fixed, onPick }: Props) {
  const t = useTranslations('admin.customers')
  const [fetched, setPresets] = useState<ChipPreset[]>([])
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    if (fixed) return
    const q = new URLSearchParams({ kind })
    if (feature) q.set('feature', feature)
    const ctl = new AbortController()
    fetch(ap(`/api/admin/ai/preset-prompts?${q.toString()}`), { signal: ctl.signal, credentials: 'same-origin' })
      .then(r => (r.ok ? r.json() : Promise.reject(r)))
      .then((j: { presets: ChipPreset[] }) => setPresets(j.presets ?? []))
      .catch(() => {})
    return () => ctl.abort()
  }, [kind, feature, fixed])

  const presets = fixed ? fixed.filter(p => p.kind === kind && (!p.feature || p.feature === feature)) : fetched
  if (presets.length === 0) return null

  return (
    <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 pb-1 max-md:py-1.5">
      {presets.map(p => {
        // Platform presets have a translation; a store's own show their scenario name.
        const key = `ai.scenario.${p.scenario}`
        const label = t.has(key) ? t(key) : scenarioLabel(p.scenario)
        const isActive = active === p.scenario
        return (
          <button
            key={`${p.feature ?? '_'}:${p.scenario}`}
            type="button"
            onClick={() => {
              setActive(p.scenario)
              onPick(fillPresetPrompt(p.prompt, { subject }))
            }}
            className={`max-md:relative max-md:min-h-8 max-md:hit-44 shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              isActive
                ? 'border-accent-500/60 bg-accent-500/10 text-accent-700 dark:text-accent-300'
                : 'border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary'
            }`}
            title={fillPresetPrompt(p.prompt, { subject })}
          >
            {label}
          </button>
        )
      })}
      {active && (
        <button
          type="button"
          onClick={() => {
            setActive(null)
            onPick('')
          }}
          className="max-md:relative max-md:min-h-8 max-md:hit-44 shrink-0 whitespace-nowrap rounded-full border border-border-default bg-surface-elevated px-3 py-1 text-xs text-foreground-muted hover:bg-surface-secondary"
          title={t('ai.presets.clear')}
        >
          {t('ai.presets.reset')}
        </button>
      )}
    </div>
  )
}

// i18n-keys: admin.customers.ai.scenario.*
// snake_case scenario -> Title Case label.
function scenarioLabel(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}
