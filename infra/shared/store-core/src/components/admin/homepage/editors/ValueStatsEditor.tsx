'use client'

import { useTranslations } from 'next-intl'
import { VALUE_STAT_METRICS, valueStatMetrics, type ValueStatMetric } from '@/lib/catalog/homepage-sections'
import { Grid, HeadingFields, LABEL_CLASS, Note, Text, useSectionBinding, type EditorProps } from './fields'

export default function ValueStatsEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const shown = new Map(valueStatMetrics(section).map(m => [m.metric, m.label]))

  function save(next: Map<ValueStatMetric, string>) {
    b.saveConfig({
      metrics: VALUE_STAT_METRICS.filter(m => next.has(m.metric)).map(m => ({
        metric: m.metric,
        label: next.get(m.metric) ?? '',
      })),
    })
  }

  function toggle(metric: ValueStatMetric, on: boolean) {
    const next = new Map(shown)
    if (on) next.set(metric, VALUE_STAT_METRICS.find(m => m.metric === metric)?.label ?? '')
    else next.delete(metric)
    save(next)
  }

  function relabel(metric: ValueStatMetric, label: string) {
    const next = new Map(shown)
    next.set(metric, label.trim() || (VALUE_STAT_METRICS.find(m => m.metric === metric)?.label ?? ''))
    save(next)
  }

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.valueStats.eyebrowHint')} />
      <div className="sm:col-span-2 space-y-2">
        <span className={LABEL_CLASS}>{t('homepage.editors.valueStats.numbers')}</span>
        {VALUE_STAT_METRICS.map(m => {
          const on = shown.has(m.metric)
          return (
            <div
              key={m.metric}
              className="grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] items-end gap-2 sm:gap-3"
            >
              <label className="flex items-center gap-2 text-sm text-foreground min-h-8 max-md:min-h-11 cursor-pointer">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!canWrite}
                  onChange={e => toggle(m.metric, e.target.checked)}
                  className="accent-accent-500"
                />
                {/* i18n-keys: admin.core.homepage.editors.valueStats.metrics.* */}
                {t(`homepage.editors.valueStats.metrics.${m.metric}`)}
              </label>
              {on ? (
                <Text
                  label={t('homepage.editors.shared.label')}
                  aiLabel="Label"
                  value={shown.get(m.metric) ?? m.label}
                  disabled={!canWrite}
                  aiContext={`Caption under the live "${m.label}" number, 1-3 words.`}
                  onCommit={v => relabel(m.metric, v)}
                />
              ) : (
                <div />
              )}
            </div>
          )
        })}
      </div>
      <Note>{t('homepage.editors.valueStats.note')}</Note>
    </Grid>
  )
}
