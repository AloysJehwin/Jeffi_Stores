'use client'

import { useTranslations } from 'next-intl'
import { Rocket } from 'lucide-react'
import type { EcomPreset } from '@/lib/google-ads/ecom-presets'

// "Promote ecom": ready-made Search campaigns for the ecom site. Shown only when the server sent presets, which it does
// only on the flagship connected in platform mode. Picking one fills the wizard; the admin reviews it as usual.

// Preset id → message key; label and blurb fall back to the lib's English.
const PRESET_KEY: Record<string, string> = { ecom_store: 'ecomStore', ecom_showcase: 'ecomShowcase' }

export default function EcomPresets({ presets, onPick }: { presets: EcomPreset[]; onPick: (p: EcomPreset) => void }) {
  const t = useTranslations('admin.marketing')
  if (!presets.length) return null
  // i18n-keys: admin.marketing.googleAds.wizard.presets.items.*
  const text = (p: EcomPreset, field: 'label' | 'blurb') => {
    const key = `googleAds.wizard.presets.items.${PRESET_KEY[p.id]}.${field}`
    return t.has(key) ? t(key) : p[field]
  }
  return (
    <section aria-label={t('googleAds.wizard.presets.title')} className="rounded-lg border border-accent-500/30 bg-accent-500/5 p-3 space-y-2">
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Rocket className="w-4 h-4 text-accent-600" /> {t('googleAds.wizard.presets.title')}
      </p>
      <p className="text-xs text-foreground-muted">
        {t('googleAds.wizard.presets.intro')}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {presets.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p)}
            className="rounded-lg border border-border-default bg-surface p-3 text-start hover:bg-surface-secondary"
          >
            <p className="text-sm font-medium text-foreground">{text(p, 'label')}</p>
            <p className="text-xs text-foreground-muted mt-1">{text(p, 'blurb')}</p>
            <p className="text-xs text-foreground-secondary mt-1">
              {t('googleAds.wizard.presets.summary', { budget: String(p.dailyBudget), keywords: p.keywords.length })}
            </p>
          </button>
        ))}
      </div>
    </section>
  )
}
