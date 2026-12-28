'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import { currencySymbol } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, NumberInput } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { ALERT_TONES, MAX_ALERTS, type AlertRule, type AlertTone, type Format, type WidgetConfig } from '@/lib/dashboards/types'
import { TONE_COLOR } from '../card-look'
import { useWidgetText } from '../stores'

const TONE = { red: 'colors.red', amber: 'colors.amber', green: 'colors.emerald' } as const

/** A goal with its bar, and rules that colour the value. */
export function GoalTab({ cfg, onChange, format }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void; format: Format }) {
  const { t } = useWidgetText()
  const word = useTranslations('admin.adjust')
  const kit = useTranslations('admin.adjust.cardKit')
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const rules = cfg.alerts ?? []
  const setRules = (alerts: AlertRule[]) => set({ alerts: alerts.length ? alerts : undefined })
  const setRule = (i: number, patch: Partial<AlertRule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="space-y-5">
      <FormField label={t('form.target')} hint={t('adjust.goalHint')}>
        <Amount label={t('form.target')} format={format} value={cfg.target} onChange={(target) => set({ target })} />
      </FormField>
      <FormField label={t('adjust.rules')} hint={rules.length > 1 ? t('adjust.rulesHint') : undefined}>
        <div className="space-y-2">
          {rules.map((r, i) => (
            // A phone gives a rule two lines: when and how much, then its colour and the way to remove it.
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 max-md:grid-cols-2">
              <AdminSelect sm ariaLabel={t('filterOp')} value={r.op} options={(['lt', 'gt'] as const).map((op) => ({ value: op, label: t(`ops.${op}`) }))} onChange={(op) => setRule(i, { op: op as AlertRule['op'] })} />
              <Amount label={t('filterValue')} format={format} value={r.value} onChange={(value) => setRule(i, { value: value ?? 0 })} />
              <AdminSelect sm ariaLabel={t('form.color')} value={r.tone} options={ALERT_TONES.map((tone) => ({ value: tone, label: word(TONE[tone]) }))} onChange={(tone) => setRule(i, { tone: tone as AlertTone })} />
              <button type="button" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label={t('adjust.removeRule')} title={t('adjust.removeRule')} className="max-md:justify-self-end control-md control-icon text-foreground-muted hover:bg-surface-secondary hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
              <span aria-hidden className="col-span-full -mt-1 h-0.5 rounded-full" style={{ background: TONE_COLOR[r.tone] }} />
              <div className="col-span-full">
                <Toggle size="sm" checked={!!r.notify} onChange={(on) => setRule(i, { notify: on ? true : undefined })} label={kit('notify')} />
              </div>
            </div>
          ))}
          {rules.length < MAX_ALERTS && (
            <button
              type="button"
              onClick={() => setRules([...rules, { op: 'lt', value: cfg.target ?? 0, tone: ALERT_TONES.find((tone) => !rules.some((r) => r.tone === tone)) ?? 'red' }])}
              className="control-md w-full border border-dashed border-border-default font-medium text-accent-500 hover:bg-surface-secondary"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t('adjust.addRule')}
            </button>
          )}
        </div>
      </FormField>
    </div>
  )
}

/** A number in the value's own unit: shares are typed as per cent, money carries its sign. */
function Amount({ label, format, value, onChange }: { label: string; format: Format; value: number | undefined; onChange: (v: number | undefined) => void }) {
  const currency = useStoreConfig().region?.currency
  const by = format === 'pct' ? 100 : 1
  const shown = (v: number | undefined) => (v === undefined ? '' : String(+(v * by).toFixed(6)))
  // What is typed stays as typed ("1.", "0.50") while it means the same number.
  const [typed, setTyped] = useState(shown(value))
  const parsed = typed.trim() === '' || !Number.isFinite(Number(typed)) ? undefined : Number(typed) / by
  const text = shown(parsed) === shown(value) ? typed : shown(value)
  const sign = format === 'pct' ? '%' : format === 'money' ? currencySymbol(currency ?? PLATFORM_CURRENCY) : format === 'charge' ? currencySymbol(PLATFORM_CURRENCY) : ''
  return (
    <div className="relative">
      {sign && format !== 'pct' && <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm text-foreground-muted">{sign}</span>}
      <NumberInput
        aria-label={label}
        enterKeyHint="done"
        value={text}
        step="any"
        onChange={(e) => {
          setTyped(e.target.value)
          onChange(e.target.value.trim() === '' ? undefined : Number(e.target.value) / by)
        }}
        className={sign ? (format === 'pct' ? '!pe-8' : sign.length > 2 ? '!ps-12' : '!ps-8') : ''}
      />
      {format === 'pct' && <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-foreground-muted">%</span>}
    </div>
  )
}
