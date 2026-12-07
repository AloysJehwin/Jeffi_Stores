'use client'

import { useTranslations } from 'next-intl'
import type { OpDef } from './operations'

const CHOICE_KEYS: Record<string, string> = {
  computed: 'computed',
  'In Stock': 'inStock',
  'Low Stock': 'lowStock',
  'Out of Stock': 'outOfStock',
}

/** The value of a history entry in words, after its operation's name. */
export default function LogValue({ def, value }: { def?: OpDef; value: any }) {
  const t = useTranslations('admin.core')

  function words(): string | null {
    if (value == null) return def?.clearable ? t('controls.history.cleared') : null
    if (typeof value !== 'object') {
      const s = String(value)
      if (def?.inputType === 'gst') return `${s}%`
      // i18n-keys: admin.core.controls.options.*
      return def?.options?.includes(s) ? t(`controls.options.${def.key}.${s}`) : s
    }
    if (value.unit) return `${value.unit}${value.factor ? ` (×${value.factor})` : ''}`
    if (value.slot != null) return t('controls.history.image', { slot: String(value.slot) })
    if (value.source === 'site_controls') return t('controls.history.fromSiteControls')
    if (def?.key === 'set_stock_sync' || def?.key === 'set_stock_status') {
      const parts = ['products', 'variants', 'subs']
        .filter(l => CHOICE_KEYS[value[l]])
        // i18n-keys: admin.core.controls.stock.levels.*
        // i18n-keys: admin.core.controls.stock.choices.*
        .map(l => `${t(`controls.stock.levels.${l}`)}: ${t(`controls.stock.choices.${CHOICE_KEYS[value[l]]}`)}`)
      if (def.key === 'set_stock_sync') parts.unshift(t(value.enabled ? 'controls.stock.on' : 'controls.stock.off'))
      return parts.join(', ')
    }
    return Object.values(value).join(', ')
  }

  const text = words()
  return text ? <span className="ml-1 text-foreground-muted [overflow-wrap:anywhere]">— {text}</span> : null
}
