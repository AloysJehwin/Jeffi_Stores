'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { FormField, NumberInput, MoneyInput, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import DatePicker from '@/components/ui/DatePicker'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import {
  ACCOUNT_TYPE_VALUES, CHURN_RISK_VALUES, CUSTOMER_TYPE_VALUES, EMAIL_ACTIONS, HEALTH_METRICS, INDIAN_STATES, ORDER_SOURCE_VALUES,
  ORDER_STATUS_VALUES, PAYMENT_STATUS_VALUES, SIGNUP_METHOD_VALUES,
  postcodeStart, type Condition, type DateRule, type NumberRule,
} from '@/lib/campaigns/scenario-builder'

type Vars = Record<string, string | number>
export function useTb() {
  const t = useTranslations('admin.customers')
  return (k: string, v?: Vars) => t(`scenarios.builder.${k}`, v)
}

const numOf = (s: string) => (s === '' ? undefined : Number(s))
const isoDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10)
const chipCls = (on: boolean) => `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:relative max-md:hit-44 ${on ? 'border-accent-500 bg-accent-500 text-white' : 'border-border-default bg-surface text-foreground-secondary hover:text-foreground'}`
const rowCls = 'flex flex-wrap items-end gap-3'

// i18n-keys: admin.customers.scenarios.builder.*
export function ToggleChips({ options, selected, onChange, label }: { options: readonly string[]; selected: string[]; onChange: (v: string[]) => void; label?: (v: string) => string }) {
  const b = useTb()
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(o => {
        const on = selected.includes(o)
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? selected.filter(x => x !== o) : [...selected, o])} className={chipCls(on)}>
            {label ? label(o) : b(`value.${o}`)}
          </button>
        )
      })}
    </div>
  )
}

export function RemovableChips({ items, onRemove }: { items: Array<{ key: string; label: string }>; onRemove: (key: string) => void }) {
  const b = useTb()
  if (!items.length) return null
  return (
    <div className="flex flex-wrap gap-1.5 pt-1.5 max-md:gap-3">
      {items.map(i => (
        <span key={i.key} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border-default bg-surface-secondary py-0.5 ps-2.5 pe-1 text-xs text-foreground max-md:min-h-8">
          <span className="truncate">{i.label}</span>
          <button type="button" onClick={() => onRemove(i.key)} aria-label={b('removeItem', { name: i.label })} className="rounded-full p-0.5 text-foreground-muted hover:text-foreground max-md:relative max-md:hit-44">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  )
}

/** Typeahead that collects picked items as removable chips; names stay index-aligned with ids. */
export function IdPicker({ type, ids, names, onChange, label, placeholder }: { type: 'products' | 'categories' | 'brands'; ids: string[]; names?: string[]; onChange: (ids: string[], names: string[]) => void; label: string; placeholder?: string }) {
  const [q, setQ] = useState('')
  const labels = ids.map((id, i) => names?.[i] || id)
  return (
    <FormField label={label}>
      <AdminTypeahead
        type={type}
        value={q}
        onChange={setQ}
        placeholder={placeholder}
        onSelect={item => {
          setQ('')
          if (!ids.includes(item.id)) onChange([...ids, item.id], [...labels, item.label])
        }}
      />
      <RemovableChips items={ids.map((id, i) => ({ key: id, label: labels[i] }))} onRemove={id => { const i = ids.indexOf(id); onChange(ids.filter((_, j) => j !== i), labels.filter((_, j) => j !== i)) }} />
    </FormField>
  )
}

function OptNumber({ label, value, onChange, min = 1, max, hint, money }: { label: string; value?: number; onChange: (n?: number) => void; min?: number; max?: number; hint?: string; money?: boolean }) {
  const Input = money ? MoneyInput : NumberInput
  return (
    <FormField label={label} hint={hint}>
      <Input aria-label={label} value={value ?? ''} min={min} max={max} onChange={e => onChange(numOf(e.target.value))} className="w-32" />
    </FormField>
  )
}

function Within({ value, onChange }: { value?: number; onChange: (n?: number) => void }) {
  const b = useTb()
  return <OptNumber label={b('within')} hint={b('withinHint')} value={value} onChange={onChange} max={3650} />
}

export function NumberRuleEditor({ rule, onChange, money, max = 1e9 }: { rule: NumberRule; onChange: (r: NumberRule) => void; money?: boolean; max?: number }) {
  const b = useTb()
  const Input = money ? MoneyInput : NumberInput
  const opts = (['gte', 'lte', 'eq', 'between'] as const).map(o => ({ value: o, label: b(`op.${o}`) }))
  const setOp = (op: string) => {
    const cur = rule.op === 'between' ? rule.min : rule.n
    if (op === 'between') onChange({ op, min: cur, max: Math.min(max, cur * 2 || 10) })
    else onChange({ op: op as 'gte' | 'lte' | 'eq', n: cur })
  }
  return (
    <>
      <FormField label={b('amount')}>
        <AdminSelect value={rule.op} options={opts} onChange={setOp} className="w-36" ariaLabel={b('amount')} />
      </FormField>
      {rule.op === 'between' ? (
        <>
          <FormField label={b('min')}><Input aria-label={b('min')} value={rule.min} min={0} max={max} onChange={e => onChange({ ...rule, min: Number(e.target.value) || 0 })} className="w-28" /></FormField>
          <FormField label={b('max')}><Input aria-label={b('max')} value={rule.max} min={0} max={max} onChange={e => onChange({ ...rule, max: Number(e.target.value) || 0 })} className="w-28" /></FormField>
        </>
      ) : (
        <FormField label={b('valueLabel')}><Input aria-label={b('valueLabel')} value={rule.n} min={0} max={max} onChange={e => onChange({ ...rule, n: Number(e.target.value) || 0 })} className="w-28" /></FormField>
      )}
    </>
  )
}

export function DateRuleEditor({ rule, ops, onChange }: { rule: DateRule; ops: Array<DateRule['op']>; onChange: (r: DateRule) => void }) {
  const b = useTb()
  const setOp = (op: string) => {
    if (op === 'in_last' || op === 'more_than_ago') onChange({ op, n: 'n' in rule ? rule.n : 30, unit: 'unit' in rule && rule.unit ? rule.unit : 'days' })
    else if (op === 'between') onChange({ op, from: isoDay(-30), to: isoDay() })
    else onChange({ op } as DateRule)
  }
  return (
    <>
      <FormField label={b('when')}>
        <AdminSelect value={rule.op} options={ops.map(o => ({ value: o, label: b(`dateOp.${o}`) }))} onChange={setOp} className="w-48" ariaLabel={b('when')} />
      </FormField>
      {(rule.op === 'in_last' || rule.op === 'more_than_ago') && (
        <>
          <FormField label={b('number')}>
            <NumberInput aria-label={b('number')} value={rule.n} min={1} onChange={e => onChange({ ...rule, n: Number(e.target.value) || 1 })} className="w-24" />
          </FormField>
          <FormField label={b('unitLabel')}>
            <AdminSelect value={rule.unit ?? 'days'} options={[{ value: 'days', label: b('unit.days') }, { value: 'hours', label: b('unit.hours') }]} onChange={u => onChange({ ...rule, unit: u === 'hours' ? 'hours' : 'days' })} className="w-28" ariaLabel={b('unitLabel')} />
          </FormField>
        </>
      )}
      {rule.op === 'between' && (
        <>
          <FormField label={b('from')}><DatePicker value={rule.from} onChange={from => from && onChange({ ...rule, from })} aria-label={b('from')} /></FormField>
          <FormField label={b('to')}><DatePicker value={rule.to} onChange={to => to && onChange({ ...rule, to })} aria-label={b('to')} /></FormField>
        </>
      )}
    </>
  )
}

const DATE_OPS: Record<string, Array<DateRule['op']>> = {
  signed_up: ['in_last', 'more_than_ago', 'between', 'anniversary'],
  last_login: ['in_last', 'more_than_ago', 'between', 'never'],
  last_order: ['in_last', 'more_than_ago', 'between', 'never'],
  first_order: ['in_last', 'more_than_ago', 'between', 'never'],
}

function EmailKinds({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) {
  const b = useTb()
  const [kinds, setKinds] = useState<Array<{ kind: string; name: string }>>([])
  useEffect(() => {
    let off = false
    fetch('/api/admin/campaigns?limit=50', { credentials: 'include' })
      .then(r => r.json())
      .then(j => !off && setKinds((j.campaigns ?? []).map((c: { kind: string; name?: string }) => ({ kind: c.kind, name: c.name || c.kind }))))
      .catch(() => {})
    return () => { off = true }
  }, [])
  const all = [...kinds, ...selected.filter(k => !kinds.some(x => x.kind === k)).map(k => ({ kind: k, name: k }))]
  if (!all.length) return null
  return (
    <FormField label={b('campaignKinds')} hint={b('campaignKindsHint')} span={3}>
      <ToggleChips options={all.map(k => k.kind)} selected={selected} onChange={onChange} label={k => all.find(x => x.kind === k)?.name ?? k} />
    </FormField>
  )
}

export default function ConditionEditor({ condition: c, onChange }: { condition: Condition; onChange: (c: Condition) => void }) {
  const b = useTb()
  const locale = useLocale()
  // States and PIN prefixes are Indian; elsewhere a location is its city and postcode. Cash on delivery is Indian too.
  const india = useStoreIsIndia()
  const rating = (v?: number, set?: (n?: number) => void, label = '') => (
    <FormField label={label}>
      <AdminSelect value={v ? String(v) : ''} options={[{ value: '', label: b('anyRating') }, ...[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: String(n) }))]} onChange={x => set?.(numOf(x))} className="w-28" ariaLabel={label} />
    </FormField>
  )

  switch (c.field) {
    case 'signed_up': case 'last_login': case 'last_order': case 'first_order':
      return <div className={rowCls}><DateRuleEditor rule={c.date} ops={DATE_OPS[c.field]} onChange={date => onChange({ ...c, date })} /></div>

    case 'signup_method': case 'account_type': case 'customer_type': case 'churn_risk': {
      const all = { signup_method: SIGNUP_METHOD_VALUES, account_type: ACCOUNT_TYPE_VALUES, customer_type: CUSTOMER_TYPE_VALUES, churn_risk: CHURN_RISK_VALUES }[c.field]
      return <ToggleChips options={all} selected={c.values} onChange={values => onChange({ ...c, values })} />
    }

    case 'order_status': case 'payment_status': case 'order_source': {
      const all: readonly string[] = { order_status: ORDER_STATUS_VALUES, payment_status: PAYMENT_STATUS_VALUES, order_source: ORDER_SOURCE_VALUES }[c.field]
      return (
        <div className="space-y-3">
          <ToggleChips options={india ? all : all.filter(v => !v.startsWith('cod_'))} selected={c.values} onChange={values => onChange({ ...c, values })} />
          <div className={rowCls}><Within value={c.within} onChange={within => onChange({ ...c, within })} /></div>
        </div>
      )
    }

    case 'phone_verified':
      return <SegmentedControl ariaLabel={b('field.phone_verified')} value={c.value ? 'yes' : 'no'} onChange={v => onChange({ ...c, value: v === 'yes' })} options={[{ value: 'yes', label: b('verified') }, { value: 'no', label: b('notVerified') }]} />

    case 'location':
      return (
        <div className={rowCls}>
          {india && (
          <div className="min-w-48">
            <FormField label={b('states')}>
              <AdminSelect value="" placeholder={b('addState')} options={INDIAN_STATES.filter(s => !c.states?.includes(s)).map(s => ({ value: s, label: s }))} onChange={s => s && onChange({ ...c, states: [...(c.states ?? []), s] })} className="w-56" ariaLabel={b('states')} />
            </FormField>
            <RemovableChips items={(c.states ?? []).map(s => ({ key: s, label: s }))} onRemove={s => onChange({ ...c, states: (c.states ?? []).filter(x => x !== s) })} />
          </div>
          )}
          <FormField label={b('city')}><TextInput aria-label={b('city')} value={c.city ?? ''} maxLength={60} onChange={e => onChange({ ...c, city: e.target.value })} className="w-44" /></FormField>
          {india && <FormField label={b('pincodePrefix')}><TextInput aria-label={b('pincodePrefix')} value={c.pincodePrefix ?? ''} inputMode="numeric" maxLength={6} onChange={e => onChange({ ...c, pincodePrefix: e.target.value.replace(/\D/g, '') })} className="w-28" /></FormField>}
          {!india && <FormField label={b('pincodePrefix')}><TextInput aria-label={b('pincodePrefix')} value={c.postcodePrefix ?? ''} maxLength={10} onChange={e => onChange({ ...c, postcodePrefix: postcodeStart(e.target.value) })} className="w-28" /></FormField>}
        </div>
      )

    case 'birthday':
      return (
        <div className={rowCls}>
          <FormField label={b('when')}>
            <AdminSelect value={c.when} options={(['today', 'next_days', 'month', 'known'] as const).map(w => ({ value: w, label: b(`birthday.${w}`) }))} onChange={w => onChange({ id: c.id, negate: c.negate, field: 'birthday', when: w as typeof c.when, ...(w === 'next_days' ? { n: 7 } : {}), ...(w === 'month' ? { month: new Date().getMonth() + 1 } : {}) })} className="w-48" ariaLabel={b('when')} />
          </FormField>
          {c.when === 'next_days' && <OptNumber label={b('days')} value={c.n} min={1} max={60} onChange={n => onChange({ ...c, n: n ?? 7 })} />}
          {c.when === 'month' && (
            <FormField label={b('month')}>
              <AdminSelect value={String(c.month ?? 1)} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(2023, i, 1).toLocaleString(locale, { month: 'long' }) }))} onChange={m => onChange({ ...c, month: Number(m) })} className="w-40" ariaLabel={b('month')} />
            </FormField>
          )}
        </div>
      )

    case 'order_count': case 'total_spent': case 'avg_order_value':
      return (
        <div className={rowCls}>
          <NumberRuleEditor rule={c.num} money={c.field !== 'order_count'} onChange={num => onChange({ ...c, num })} />
          <Within value={c.within} onChange={within => onChange({ ...c, within })} />
        </div>
      )

    case 'delivered':
      return (
        <div className={rowCls}>
          <OptNumber label={b('daysFrom')} value={c.minDays} min={0} max={365} onChange={n => onChange({ ...c, minDays: n ?? 0 })} />
          <OptNumber label={b('daysTo')} value={c.maxDays} min={1} max={365} onChange={n => onChange({ ...c, maxDays: n ?? 1 })} />
        </div>
      )

    case 'bought_products': case 'bought_category': case 'bought_brand': {
      const type = { bought_products: 'products', bought_category: 'categories', bought_brand: 'brands' }[c.field] as 'products' | 'categories' | 'brands'
      return (
        <div className={rowCls}>
          <div className="min-w-64 flex-1">
            <IdPicker type={type} ids={c.ids} names={c.names} label={b(`pick.${type}`)} placeholder={b('searchPlaceholder')} onChange={(ids, names) => onChange({ ...c, ids, names })} />
          </div>
          <Within value={c.within} onChange={within => onChange({ ...c, within })} />
        </div>
      )
    }

    case 'cart':
      return (
        <div className={rowCls}>
          <OptNumber label={b('idleHours')} value={c.idleHours} max={2160} onChange={idleHours => onChange({ ...c, idleHours })} />
          <OptNumber label={b('minCartValue')} value={c.minValue} min={0} money onChange={minValue => onChange({ ...c, minValue })} />
          <OptNumber label={b('minItems')} value={c.minItems} max={1000} onChange={minItems => onChange({ ...c, minItems })} />
          <div className="min-w-64 flex-1">
            <IdPicker type="categories" ids={c.categoryIds ?? []} names={c.categoryNames} label={b('cartCategories')} placeholder={b('searchPlaceholder')} onChange={(categoryIds, categoryNames) => onChange({ ...c, categoryIds, categoryNames })} />
          </div>
        </div>
      )

    case 'wishlist':
      return (
        <div className={rowCls}>
          <OptNumber label={b('minItems')} value={c.minItems} max={1000} onChange={minItems => onChange({ ...c, minItems })} />
          <OptNumber label={b('priceDropPct')} value={c.priceDropPct} max={90} onChange={priceDropPct => onChange({ ...c, priceDropPct })} />
          <label className="flex h-control items-center gap-2 text-sm text-foreground-secondary">
            <input type="checkbox" checked={!!c.backInStock} onChange={e => onChange({ ...c, backInStock: e.target.checked })} className="h-4 w-4 accent-accent-500" />
            {b('backInStock')}
          </label>
        </div>
      )

    case 'reviews':
      return (
        <div className={rowCls}>
          <NumberRuleEditor rule={c.num} max={10000} onChange={num => onChange({ ...c, num })} />
          {rating(c.minRating, minRating => onChange({ ...c, minRating }), b('minRating'))}
          {rating(c.maxRating, maxRating => onChange({ ...c, maxRating }), b('maxRating'))}
          <Within value={c.within} onChange={within => onChange({ ...c, within })} />
        </div>
      )

    case 'email_activity':
      return (
        <div className={rowCls}>
          <FormField label={b('action')}>
            <AdminSelect value={c.action} options={EMAIL_ACTIONS.map(a => ({ value: a, label: b(`emailAction.${a}`) }))} onChange={a => onChange({ ...c, action: a as typeof c.action })} className="w-40" ariaLabel={b('action')} />
          </FormField>
          <OptNumber label={b('inLastDays')} value={c.within} max={3650} onChange={n => onChange({ ...c, within: n ?? 30 })} />
          <FormField label={b('channel')}>
            <AdminSelect value={c.channel ?? ''} options={[{ value: '', label: b('channelAny') }, { value: 'email', label: b('channelEmail') }, { value: 'whatsapp', label: b('channelWhatsapp') }]} onChange={ch => onChange({ ...c, channel: ch === 'email' || ch === 'whatsapp' ? ch : undefined })} className="w-40" ariaLabel={b('channel')} />
          </FormField>
          <div className="basis-full"><EmailKinds selected={c.kinds ?? []} onChange={kinds => onChange({ ...c, kinds })} /></div>
        </div>
      )

    case 'health_score':
      return (
        <div className={rowCls}>
          <FormField label={b('metric')}>
            <AdminSelect value={c.metric} options={HEALTH_METRICS.map(m => ({ value: m, label: b(`healthMetric.${m}`) }))} onChange={m => onChange({ ...c, metric: m as typeof c.metric })} className="w-48" ariaLabel={b('metric')} />
          </FormField>
          <NumberRuleEditor rule={c.num} max={100} onChange={num => onChange({ ...c, num })} />
        </div>
      )
  }
}
