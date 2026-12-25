'use client'

import { Plus, Trash2, TriangleAlert } from 'lucide-react'
import { FormButton, FormField, MoneyInput, NumberInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import AdminSelect from '@/components/admin/AdminSelect'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import {
  CONDITION_FIELDS, MAX_CONDITIONS, MAX_GROUPS, PRODUCT_PICKS, compileScenarioSpec, defaultCondition, describeScenarioSpec, newRuleId,
  type Condition, type ConditionField, type ConditionGroup, type ProductSpec, type ScenarioSpec,
} from '@/lib/campaigns/scenario-builder'
import ConditionEditor, { IdPicker, useTb } from './ConditionEditor'

const SECTIONS = ['profile', 'orders', 'products', 'cart', 'engagement'] as const
const numOf = (s: string) => (s === '' ? undefined : Number(s))
const DEFAULT_PRODUCTS: ProductSpec = { pick: 'featured', limit: 6 }

function ConditionRow({ condition, onChange, onRemove }: { condition: Condition; onChange: (c: Condition) => void; onRemove: () => void }) {
  const b = useTb()
  const name = b(`field.${condition.field}`)
  return (
    <div className="rounded-lg border border-border-default bg-surface p-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-foreground">{name}</span>
        <SegmentedControl
          ariaLabel={b('isOrIsNot', { name })}
          value={condition.negate ? 'not' : 'is'}
          onChange={v => onChange({ ...condition, negate: v === 'not' ? true : undefined })}
          options={[{ value: 'is', label: b('is') }, { value: 'not', label: b('isNot') }]}
        />
        <button type="button" onClick={onRemove} aria-label={b('removeCondition', { name })} title={b('removeCondition', { name })} className="ml-auto rounded-md p-1.5 text-foreground-muted hover:bg-surface-secondary hover:text-red-600">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <ConditionEditor condition={condition} onChange={onChange} />
    </div>
  )
}

function GroupCard({ group, index, canRemove, onChange, onRemove }: { group: ConditionGroup; index: number; canRemove: boolean; onChange: (g: ConditionGroup) => void; onRemove: () => void }) {
  const b = useTb()
  const options = SECTIONS.flatMap(s => CONDITION_FIELDS.filter(f => f.section === s).map(f => ({ value: f.field, label: b(`field.${f.field}`), group: b(`section.${s}`) })))
  const setCondition = (c: Condition) => onChange({ ...group, conditions: group.conditions.map(x => (x.id === c.id ? c : x)) })
  return (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{b('groupTitle', { n: index + 1 })}</span>
        <SegmentedControl
          ariaLabel={b('matchLabel')}
          value={group.match}
          onChange={match => onChange({ ...group, match })}
          options={[{ value: 'all', label: b('matchAll') }, { value: 'any', label: b('matchAny') }]}
        />
        {canRemove && (
          <button type="button" onClick={onRemove} aria-label={b('removeGroup', { n: index + 1 })} title={b('removeGroup', { n: index + 1 })} className="ml-auto rounded-md p-1.5 text-foreground-muted hover:bg-surface-secondary hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {group.conditions.length === 0 && <p className="text-xs text-foreground-muted">{b('emptyGroup')}</p>}
      {group.conditions.map((c, i) => (
        <div key={c.id} className="space-y-2">
          {i > 0 && <p className="text-center text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{group.match === 'any' ? b('or') : b('and')}</p>}
          <ConditionRow condition={c} onChange={setCondition} onRemove={() => onChange({ ...group, conditions: group.conditions.filter(x => x.id !== c.id) })} />
        </div>
      ))}
      <div className="max-w-xs">
        <AdminSelect
          value=""
          placeholder={group.conditions.length >= MAX_CONDITIONS ? b('maxConditions', { n: MAX_CONDITIONS }) : b('addCondition')}
          disabled={group.conditions.length >= MAX_CONDITIONS}
          options={options}
          ariaLabel={b('addCondition')}
          onChange={f => f && onChange({ ...group, conditions: [...group.conditions, defaultCondition(f as ConditionField)] })}
        />
      </div>
    </div>
  )
}

function ProductsSection({ value, onChange }: { value: ProductSpec | null; onChange: (p: ProductSpec | null) => void }) {
  const b = useTb()
  const set = (patch: Partial<ProductSpec>) => value && onChange({ ...value, ...patch })
  return (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked ? DEFAULT_PRODUCTS : null)} className="h-4 w-4 accent-accent-500" />
        {b('showProducts')}
      </label>
      {!value && <p className="text-xs text-foreground-muted">{b('showProductsHint')}</p>}
      {value && (
        <div className="flex flex-wrap items-end gap-3">
          <FormField label={b('productPick')}>
            <AdminSelect value={value.pick} options={PRODUCT_PICKS.map(p => ({ value: p, label: b(`productPicks.${p}`) }))} onChange={pick => set({ pick: pick as ProductSpec['pick'], ...(pick === 'bestsellers' ? { bestsellerDays: value.bestsellerDays ?? 30 } : {}) })} className="w-48" ariaLabel={b('productPick')} />
          </FormField>
          <FormField label={b('productLimit')}>
            <NumberInput aria-label={b('productLimit')} value={value.limit} min={1} max={8} onChange={e => set({ limit: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} className="w-24" />
          </FormField>
          {value.pick === 'bestsellers' && (
            <FormField label={b('bestsellerDays')}>
              <NumberInput aria-label={b('bestsellerDays')} value={value.bestsellerDays ?? ''} min={1} max={3650} onChange={e => set({ bestsellerDays: numOf(e.target.value) })} className="w-28" />
            </FormField>
          )}
          {value.pick === 'selected' && (
            <div className="min-w-64 flex-1">
              <IdPicker type="products" ids={value.ids ?? []} names={value.names} label={b('selectedProducts')} placeholder={b('searchPlaceholder')} onChange={(ids, names) => set({ ids, names })} />
            </div>
          )}
          <div className="min-w-56 flex-1">
            <IdPicker type="categories" ids={value.categoryIds ?? []} names={value.categoryNames} label={b('productCategories')} placeholder={b('searchPlaceholder')} onChange={(categoryIds, categoryNames) => set({ categoryIds, categoryNames })} />
          </div>
          <div className="min-w-56 flex-1">
            <IdPicker type="brands" ids={value.brandIds ?? []} names={value.brandNames} label={b('productBrands')} placeholder={b('searchPlaceholder')} onChange={(brandIds, brandNames) => set({ brandIds, brandNames })} />
          </div>
          <FormField label={b('minPrice')}><MoneyInput aria-label={b('minPrice')} value={value.minPrice ?? ''} min={0} onChange={e => set({ minPrice: numOf(e.target.value) })} className="w-32" /></FormField>
          <FormField label={b('maxPrice')}><MoneyInput aria-label={b('maxPrice')} value={value.maxPrice ?? ''} min={0} onChange={e => set({ maxPrice: numOf(e.target.value) })} className="w-32" /></FormField>
          <label className="flex h-control items-center gap-2 text-sm text-foreground-secondary">
            <input type="checkbox" checked={!!value.inStockOnly} onChange={e => set({ inStockOnly: e.target.checked })} className="h-4 w-4 accent-accent-500" />
            {b('inStockOnly')}
          </label>
        </div>
      )}
    </div>
  )
}

export default function ScenarioFilterBuilder({ value, onChange, readOnly }: { value: ScenarioSpec; onChange: (s: ScenarioSpec) => void; readOnly?: boolean }) {
  const currency = useStoreConfig().region?.currency
  const b = useTb()
  const { incomplete } = compileScenarioSpec(value)
  const setGroup = (g: ConditionGroup) => onChange({ ...value, groups: value.groups.map(x => (x.id === g.id ? g : x)) })
  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-3 border-0 p-0">
      {value.groups.map((g, i) => (
        <div key={g.id} className="space-y-3">
          {i > 0 && (
            <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">
              <span className="h-px flex-1 bg-border-default" />
              {b('and')}
              <span className="h-px flex-1 bg-border-default" />
            </div>
          )}
          <GroupCard group={g} index={i} canRemove={value.groups.length > 1} onChange={setGroup} onRemove={() => onChange({ ...value, groups: value.groups.filter(x => x.id !== g.id) })} />
        </div>
      ))}
      {value.groups.length < MAX_GROUPS && (
        <FormButton type="button" variant="secondary" icon={Plus} onClick={() => onChange({ ...value, groups: [...value.groups, { id: newRuleId(), match: 'all', conditions: [] }] })}>
          {b('addGroup')}
        </FormButton>
      )}
      <ProductsSection value={value.products} onChange={products => onChange({ ...value, products })} />
      <div className="rounded-lg border-l-2 border-accent-500 bg-surface-secondary p-3">
        <p className="mb-1 text-[10px] uppercase tracking-wide text-foreground-muted">{b('summaryLabel')}</p>
        <p className="text-sm text-foreground-secondary">{describeScenarioSpec(value, currency)}</p>
      </div>
      {incomplete > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
          {b('incomplete', { count: incomplete })}
        </p>
      )}
    </fieldset>
  )
}
