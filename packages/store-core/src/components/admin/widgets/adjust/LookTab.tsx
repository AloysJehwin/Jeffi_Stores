'use client'

import type { ReactNode } from 'react'
import { Ban } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import Toggle from '@/components/ui/Toggle'
import { CARD_ICONS, type ShowParts, type WidgetConfig, type WidgetType } from '@/lib/dashboards/types'
import { CARD_ICON } from '../card-icons'
import { ColorField } from './ColorField'
import type { BuiltinInfo } from './edit'

/** Types whose value or first line takes the card's colour; the others take it as their background. */
const COLORED = new Set<WidgetType>(['tile', 'number', 'progress', 'gauge', 'line', 'area', 'bar', 'combo', 'multi', 'heat', 'map'])

type Part = keyof ShowParts

/** How a card looks: its type, colour, icon, size of its value and what stands on it. */
export function LookTab({
  cfg,
  onChange,
  page,
  types,
  numbers,
  chart,
}: {
  cfg: WidgetConfig
  onChange: (cfg: WidgetConfig) => void
  page?: BuiltinInfo
  /** The pictures of the types, for a card built from the catalog. */
  types?: ReactNode
  /** How its numbers are written, for a card with values of the catalog. */
  numbers?: ReactNode
  /** How a chart over time draws its values. */
  chart?: ReactNode
}) {
  // i18n-keys: admin.adjust.sizes.*
  // i18n-keys: admin.adjust.part.*
  // i18n-keys: admin.adjust.icons.*
  const t = useTranslations('admin.adjust')
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const kpi = page ? page.kpi : cfg.type === 'tile'
  const value = kpi || (!page && cfg.type === 'number')
  const colored = page ? page.kpi : COLORED.has(cfg.type)
  const own = !cfg.builtin
  const parts: Part[] = kpi ? ['delta', 'sub', 'icon', ...(own || cfg.extras?.length ? (['spark'] as const) : [])] : value ? ['delta', 'spark'] : []
  const shown = (p: Part) => (p === 'spark' ? !!cfg.show?.spark : cfg.show?.[p] !== false)
  const show = (p: Part, on: boolean) => {
    const { [p]: _, ...rest } = cfg.show ?? {}
    const next = { ...rest, ...(p === 'spark' ? on && { spark: true } : !on && { [p]: false }) } as ShowParts
    set({ show: Object.keys(next).length ? next : undefined })
  }
  return (
    <div className="space-y-5">
      {types && <FormField label={t('type')}>{types}</FormField>}
      {chart}
      <FormField label={colored ? t('color') : t('background')}>
        <ColorField label={colored ? t('color') : t('background')} value={cfg.color} onChange={(color) => set({ color, tint: color && (!colored || cfg.tint) ? true : undefined })} />
        {colored && cfg.color && (
          <div className="mt-3">
            <Toggle size="sm" checked={!!cfg.tint} onChange={(on) => set({ tint: on || undefined })} label={t('tint')} />
          </div>
        )}
      </FormField>
      {value && (
        <FormField label={t('size')}>
          <SegmentedControl ariaLabel={t('size')} value={cfg.size ?? 'm'} onChange={(v) => set({ size: v === 'm' ? undefined : (v as 's' | 'l') })} options={['s', 'm', 'l'].map((v) => ({ value: v, label: t(`sizes.${v}`) }))} />
        </FormField>
      )}
      {numbers}
      {parts.length > 0 && (
        <FormField label={t('parts')}>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {parts.map((p) => (
              <Toggle key={p} size="sm" checked={shown(p)} onChange={(on) => show(p, on)} label={t(`part.${p}`)} />
            ))}
          </div>
        </FormField>
      )}
      {(kpi || own || page?.titled) && shown('icon') && (
        <FormField label={t('icon')}>
          <div role="group" aria-label={t('icon')} className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1.5">
            <IconChoice on={!cfg.icon} label={page?.kpi && cfg.builtin ? t('pageIcon') : t('noIcon')} onClick={() => set({ icon: undefined })}>
              <Ban className="h-4 w-4" />
            </IconChoice>
            {CARD_ICONS.map((k) => {
              const Icon = CARD_ICON[k]
              return (
                <IconChoice key={k} on={cfg.icon === k} label={t(`icons.${k}`)} onClick={() => set({ icon: k })}>
                  <Icon className="h-4 w-4" />
                </IconChoice>
              )
            })}
          </div>
        </FormField>
      )}
    </div>
  )
}

function IconChoice({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex aspect-square items-center justify-center rounded-lg border ${on ? 'border-accent-500 bg-accent-500/5 text-accent-500' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
    >
      {children}
    </button>
  )
}
