'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useAdminPages } from '@/contexts/AdminPagesContext'
import { isCardLink } from '@/lib/dashboards/layout'
import { isDimChart, isTimeChart, type CardWidth, type WidgetConfig } from '@/lib/dashboards/types'
import type { BuiltinInfo } from './edit'

const WIDTHS: { w: CardWidth; share: number }[] = [
  { w: 1, share: 25 },
  { w: 't1', share: 33 },
  { w: 2, share: 50 },
  { w: 't2', share: 67 },
  { w: 3, share: 75 },
  { w: 4, share: 100 },
]

/** A card's words, where a click on it goes, and its size. */
export function NameTab({ cfg, onChange, page, name, tiles, linked }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void; page?: BuiltinInfo; /** Its name when none is given. */ name: string; /** A card of a KPI row, which sizes its cards itself. */ tiles: boolean; linked: boolean }) {
  // i18n-keys: admin.adjust.widths.*
  // i18n-keys: admin.adjust.heights.*
  const t = useTranslations('admin.adjust')
  const pages = useAdminPages()
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const kpi = page ? page.kpi : cfg.type === 'tile'
  const tall = !page && (isTimeChart(cfg.type) || isDimChart(cfg.type))
  const links = useMemo(() => {
    const seen = new Set<string>()
    return pages.flatMap((p) => {
      if ((p.kind !== 'page' && p.kind !== 'tab') || p.locked || seen.has(p.href) || !isCardLink(p.href)) return []
      seen.add(p.href)
      return [{ value: p.href, label: p.parent ? `${p.parent} › ${p.label}` : p.label, group: p.group }]
    })
  }, [pages])
  return (
    <div className="space-y-5">
      {(!page || page.kpi || page.titled) && (
        <FormField label={t('title')} hint={page && cfg.builtin ? t('titlePage') : t('titleOwn')}>
          <TextInput aria-label={t('title')} value={cfg.title ?? ''} maxLength={80} placeholder={name} onChange={(e) => set({ title: e.target.value || undefined })} />
        </FormField>
      )}
      {(!page || page.kpi) && (
        <FormField label={kpi ? t('sub') : t('besideTitle')}>
          <TextInput aria-label={kpi ? t('sub') : t('besideTitle')} value={cfg.sub ?? ''} maxLength={120} onChange={(e) => set({ sub: e.target.value || undefined })} />
        </FormField>
      )}
      <FormField label={t('note')} hint={t('noteHint')}>
        <TextArea aria-label={t('note')} rows={2} value={cfg.note ?? ''} maxLength={240} onChange={(e) => set({ note: e.target.value || undefined })} />
      </FormField>
      {linked && links.length > 0 && (!page || page.kpi) && (
        <FormField label={t('link')} hint={t('linkHint')}>
          <AdminSelect ariaLabel={t('link')} value={cfg.link ?? ''} options={[{ value: '', label: page && cfg.builtin ? t('pageLink') : t('noLink') }, ...links]} onChange={(v) => set({ link: v || undefined })} />
        </FormField>
      )}
      {!tiles && (
        <FormField label={t('width')}>
          <div role="group" aria-label={t('width')} className="grid grid-cols-3 gap-2">
            {WIDTHS.map(({ w, share }) => (
              <button
                key={w}
                type="button"
                aria-pressed={cfg.w === w}
                onClick={() => set({ w })}
                className={`rounded-xl border p-2 text-xs ${cfg.w === w ? 'border-accent-500 bg-accent-500/5 font-medium text-foreground' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                <span aria-hidden className="mb-1.5 block h-4 w-full rounded bg-surface-secondary">
                  <span className={`block h-full rounded ${cfg.w === w ? 'bg-accent-500' : 'bg-foreground-muted'}`} style={{ width: `${share}%` }} />
                </span>
                {t(`widths.${w}`)}
              </button>
            ))}
          </div>
        </FormField>
      )}
      {tall && (
        <FormField label={t('height')}>
          <SegmentedControl ariaLabel={t('height')} value={String(cfg.h)} onChange={(v) => set({ h: +v as WidgetConfig['h'] })} options={['1', '2', '3'].map((v) => ({ value: v, label: t(`heights.${v}`) }))} />
        </FormField>
      )}
    </div>
  )
}
