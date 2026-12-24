'use client'

import { useTranslations } from 'next-intl'
import { Plus, Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, SegmentedControl, TextInput } from '@/components/admin/kit'
import type { FieldCatalog } from '@controller/lib/ecom-campaigns/segments'
import type { Rule, RuleOp, Rules } from '@controller/lib/ecom-campaigns/types'

type Kind = 'text' | 'custom' | 'consent' | 'tags' | 'bool' | 'date' | 'dataset'

const BASE: Record<string, Kind> = { name: 'text', email: 'text', phone: 'text', company: 'text', city: 'text', consent: 'consent', tags: 'tags', email_valid: 'bool', phone_valid: 'bool', created_at: 'date', dataset: 'dataset' }
const OPS: Record<Kind, RuleOp[]> = {
  text: ['eq', 'neq', 'contains', 'not_contains', 'empty', 'not_empty'],
  custom: ['eq', 'neq', 'contains', 'not_contains', 'empty', 'not_empty', 'gt', 'lt', 'older_than_days', 'within_days'],
  consent: ['eq', 'neq'],
  tags: ['has_tag', 'not_tag', 'empty', 'not_empty'],
  bool: ['eq', 'neq'],
  date: ['older_than_days', 'within_days'],
  dataset: ['eq', 'neq'],
}
const NO_VALUE: RuleOp[] = ['empty', 'not_empty']

export const kindOf = (field: string): Kind => BASE[field] ?? 'custom'

// i18n-keys: controller.marketing.campaigns.rules.fields.*
// i18n-keys: controller.marketing.campaigns.rules.ops.*
// i18n-keys: controller.marketing.campaigns.consent.*
export default function RuleEditor({ rules, catalog, onChange, disabled }: { rules: Rules; catalog: FieldCatalog | null; onChange: (r: Rules) => void; disabled?: boolean }) {
  const t = useTranslations('controller.marketing')
  const fieldOptions = [
    ...Object.keys(BASE).map(f => ({ value: f, label: t(`campaigns.rules.fields.${f}`) })),
    ...(catalog?.custom ?? []).map(c => ({ value: `fields.${c.key}`, label: c.key, hint: t('campaigns.rules.customHint', { n: c.count }) })),
  ]
  const setRule = (i: number, r: Rule) => onChange({ ...rules, conditions: rules.conditions.map((x, j) => (j === i ? r : x)) })

  function valueInput(r: Rule, i: number) {
    const k = kindOf(r.field)
    if (NO_VALUE.includes(r.op)) return null
    const set = (value: string) => setRule(i, { ...r, value })
    const select = (options: { value: string; label: string }[]) => <AdminSelect value={r.value ?? ''} disabled={disabled} onChange={set} options={options} placeholder={t('campaigns.rules.pick')} ariaLabel={t('campaigns.rules.value')} />
    if (k === 'consent') return select((['opted_in', 'unknown', 'opted_out'] as const).map(c => ({ value: c, label: t(`campaigns.consent.${c}`) })))
    if (k === 'bool') return select([{ value: 'true', label: t('campaigns.rules.yes') }, { value: 'false', label: t('campaigns.rules.no') }])
    if (k === 'dataset') return select((catalog?.datasets ?? []).map(d => ({ value: d.id, label: d.name })))
    if (k === 'tags' && catalog?.tags.length) {
      const opts = catalog.tags.map(x => ({ value: x.tag, label: `${x.tag} (${x.count})` }))
      if (r.value && !catalog.tags.some(x => x.tag === r.value)) opts.unshift({ value: r.value, label: r.value })
      return select(opts)
    }
    const days = r.op === 'older_than_days' || r.op === 'within_days'
    const samples = r.field.startsWith('fields.') ? catalog?.custom.find(c => `fields.${c.key}` === r.field)?.samples : r.field === 'city' ? catalog?.cities.map(c => c.city) : undefined
    return (
      <TextInput
        value={r.value ?? ''}
        disabled={disabled}
        inputMode={days || r.op === 'gt' || r.op === 'lt' ? 'numeric' : undefined}
        placeholder={days ? t('campaigns.rules.days') : samples?.length ? t('campaigns.rules.eg', { examples: samples.slice(0, 3).join(', ') }) : undefined}
        aria-label={t('campaigns.rules.value')}
        onChange={e => set(e.target.value)}
      />
    )
  }

  return (
    <div className="space-y-3">
      {rules.conditions.length > 1 && (
        <SegmentedControl
          ariaLabel={t('campaigns.rules.match')}
          value={rules.match}
          onChange={m => !disabled && onChange({ ...rules, match: m })}
          options={[{ value: 'all', label: t('campaigns.rules.all') }, { value: 'any', label: t('campaigns.rules.any') }]}
        />
      )}
      {rules.conditions.length === 0 && <p className="text-sm text-foreground-muted">{t('campaigns.rules.none')}</p>}
      {rules.conditions.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-center">
          <AdminSelect
            value={r.field}
            disabled={disabled}
            ariaLabel={t('campaigns.rules.field')}
            onChange={field => setRule(i, { field, op: OPS[kindOf(field)][0], value: '' })}
            options={fieldOptions}
          />
          <AdminSelect
            value={r.op}
            disabled={disabled}
            ariaLabel={t('campaigns.rules.op')}
            onChange={op => setRule(i, { ...r, op: op as RuleOp, ...(NO_VALUE.includes(op as RuleOp) ? { value: undefined } : {}) })}
            options={OPS[kindOf(r.field)].map(o => ({ value: o, label: t(`campaigns.rules.ops.${o}`) }))}
          />
          <div className="min-w-0">{valueInput(r, i)}</div>
          {!disabled && (
            <button type="button" onClick={() => onChange({ ...rules, conditions: rules.conditions.filter((_, j) => j !== i) })} aria-label={t('campaigns.rules.remove')} title={t('campaigns.rules.remove')} className="inline-flex items-center justify-center justify-self-end max-md:h-11 max-md:w-11 text-foreground-muted hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      {!disabled && rules.conditions.length < 20 && (
        <FormButton type="button" variant="secondary" icon={Plus} onClick={() => onChange({ ...rules, conditions: [...rules.conditions, { field: 'email_valid', op: 'eq', value: 'true' }] })}>
          {t('campaigns.rules.add')}
        </FormButton>
      )}
    </div>
  )
}
