'use client'

import { FormField, FormGrid } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { NumberLook, WidgetConfig } from '@/lib/dashboards/types'
import { useWidgetText } from '../stores'

/** How a card writes its numbers: in full or short, and with how many decimals. */
export function NumbersField({ cfg, onChange }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void }) {
  // i18n-keys: admin.analytics.adjust.numbersAs.*
  const { t } = useWidgetText()
  const set = (patch: NumberLook) => {
    const { short, decimals } = { ...cfg.num, ...patch }
    onChange({ ...cfg, num: short || decimals !== undefined ? { ...(short && { short }), ...(decimals !== undefined && { decimals }) } : undefined })
  }
  return (
    <FormGrid cols={2}>
      <FormField label={t('adjust.numbers')}>
        <SegmentedControl
          ariaLabel={t('adjust.numbers')}
          value={cfg.num?.short ? 'short' : 'full'}
          onChange={(v) => set({ short: v === 'short' || undefined })}
          options={(['full', 'short'] as const).map((v) => ({ value: v, label: t(`adjust.numbersAs.${v}`) }))}
        />
      </FormField>
      <FormField label={t('adjust.decimals')}>
        <SegmentedControl
          ariaLabel={t('adjust.decimals')}
          value={String(cfg.num?.decimals ?? 'auto')}
          onChange={(v) => set({ decimals: v === 'auto' ? undefined : (+v as NumberLook['decimals']) })}
          options={[{ value: 'auto', label: t('grains.auto') }, ...['0', '1', '2'].map((v) => ({ value: v, label: v }))]}
        />
      </FormField>
    </FormGrid>
  )
}
