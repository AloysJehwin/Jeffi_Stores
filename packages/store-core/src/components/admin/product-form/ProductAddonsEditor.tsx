'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { FormButton, FormField, MoneyInput, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import Toggle from '@/components/ui/Toggle'
import {
  ADDON_DEFAULT_GST,
  ADDON_DEFAULT_SAC,
  ADDON_GST_SLABS,
  ADDON_MAX_PER_KIND,
  coverText,
  normaliseAddons,
  sacSuggestionsFor,
  type AddonKind,
  type AddonTarget,
  type ProductAddon,
} from '@/lib/catalog/product-addons-shared'

export interface AddonLeaf {
  variant_id: string
  variant_name: string
  variant_sku: string | null
  sub_variant_id: string | null
  sub_variant_name: string | null
  sku: string | null
  price: number | null
}

export interface ProductAddonsState {
  loading: boolean
  error: string | null
  addons: ProductAddon[]
  leaves: AddonLeaf[]
  basePrice: number | null
  /** The product's saved GST rate and HSN, which gst_from_product add-ons follow. */
  productGst: number | null
  productHsn: string | null
  touched: boolean
  update: (fn: (a: ProductAddon[]) => ProductAddon[]) => void
}

const iconBtn = 'p-1.5 text-foreground-muted hover:text-foreground disabled:opacity-30'

/** One editor state for both kinds: loads the add-ons once and tracks whether the user touched them. */
export function useProductAddons(productId: string | null | undefined, draftId: string | null | undefined, onChange: () => void): ProductAddonsState {
  const [loading, setLoading] = useState(!!productId)
  const [error, setError] = useState<string | null>(null)
  const [addons, setAddons] = useState<ProductAddon[]>([])
  const [leaves, setLeaves] = useState<AddonLeaf[]>([])
  const [basePrice, setBasePrice] = useState<number | null>(null)
  const [productTax, setProductTax] = useState<{ gst: number | null; hsn: string | null }>({ gst: null, hsn: null })
  const [touched, setTouched] = useState(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    if (!productId) return
    let off = false
    const q = draftId ? `?draft=${encodeURIComponent(draftId)}` : ''
    fetch(`/api/admin/products/${productId}/addons${q}`, { credentials: 'same-origin' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
        return d
      })
      .then(d => {
        if (off) return
        setAddons(Array.isArray(d.addons) ? d.addons : [])
        setLeaves(Array.isArray(d.leaves) ? d.leaves : [])
        setBasePrice(d.base_price ?? null)
        setProductTax({ gst: d.gst_rate ?? null, hsn: d.hsn_code ?? null })
      })
      .catch(e => !off && setError(e.message || 'Failed'))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [productId, draftId])
  const update = (fn: (a: ProductAddon[]) => ProductAddon[]) => {
    setAddons(fn)
    setTouched(true)
    setTimeout(() => onChangeRef.current(), 0)
  }
  return { loading, error, addons, leaves, basePrice, productGst: productTax.gst, productHsn: productTax.hsn, touched, update }
}

/** Render once inside the form: posts both kinds, only after the user has edited. */
export function ProductAddonsHiddenInput({ state }: { state: ProductAddonsState }) {
  if (!state.touched) return null
  return <input type="hidden" name="_addons" value={JSON.stringify(state.addons)} readOnly />
}

const blank = (kind: AddonKind): ProductAddon => ({
  kind,
  name: '',
  description: '',
  price: 0,
  gst_rate: ADDON_DEFAULT_GST,
  hsn_code: ADDON_DEFAULT_SAC,
  // A warranty sold with the goods is part of their supply (CBIC Circular 216/10/2024).
  gst_from_product: kind === 'warranty',
  duration_months: kind === 'warranty' ? 12 : null,
  cover_type: kind === 'warranty' ? 'warranty' : null,
  per_unit: true,
  applies_to_all: true,
  is_active: true,
  targets: [],
})

const sameLeaf = (t: AddonTarget, l: AddonLeaf) => (t.variant_id ?? null) === l.variant_id && (t.sub_variant_id ?? null) === (l.sub_variant_id ?? null)

function rowState(a: ProductAddon, l: AddonLeaf) {
  const t = a.targets.find(x => sameLeaf(x, l))
  return { enabled: t ? t.enabled : a.applies_to_all, price: t?.price ?? null }
}

/** Rebuilds targets so a row exists only when it differs from the default. */
function withRows(a: ProductAddon, leaves: AddonLeaf[], applies: boolean, f: (l: AddonLeaf, cur: { enabled: boolean; price: number | null }) => { enabled: boolean; price: number | null }): ProductAddon {
  const rest = a.targets.filter(t => !leaves.some(l => sameLeaf(t, l)))
  const rows: AddonTarget[] = []
  for (const l of leaves) {
    const n = f(l, rowState(a, l))
    if (n.enabled !== applies || n.price != null) rows.push({ variant_id: l.variant_id, sub_variant_id: l.sub_variant_id, enabled: n.enabled, price: n.price })
  }
  return { ...a, applies_to_all: applies, targets: [...rest, ...rows] }
}

const num = (v: string) => (v === '' ? NaN : Number(v))

/** SAC code input with the common codes attached as a dropdown; picking one also sets its GST rate. */
function SacField({
  id,
  kind,
  name,
  value,
  disabled,
  onChange,
  onPick,
}: {
  id: string
  kind: AddonKind
  name: string
  value: string
  disabled?: boolean
  onChange: (code: string) => void
  onPick: (code: string, rate: number) => void
}) {
  const t = useTranslations('admin.commerce')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const exact = sacSuggestionsFor(kind, name).some(x => x.code === value.trim())
  const list = sacSuggestionsFor(kind, name, exact ? '' : value)
  const pick = (i: number) => {
    const x = list[i]
    if (!x) return
    onPick(x.code, x.rate)
    setOpen(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setHi(h => (list.length ? (h + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length : 0))
    } else if (e.key === 'Enter' && open && list[hi]) {
      e.preventDefault()
      pick(hi)
    } else if (e.key === 'Escape') setOpen(false)
  }
  return (
    <div className="relative">
      <TextInput
        id={id}
        role="combobox"
        aria-expanded={open && list.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        disabled={disabled}
        maxLength={20}
        placeholder={ADDON_DEFAULT_SAC}
        onFocus={() => {
          setHi(0)
          setOpen(true)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
        onChange={e => {
          onChange(e.target.value)
          setHi(0)
          setOpen(true)
        }}
      />
      {open && list.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label={t('productAddons.sacSuggestions')} className="absolute z-30 mt-1 max-h-[280px] w-full min-w-[18rem] overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl">
          {list.map((x, i) => (
            <li key={x.code} role="option" aria-selected={x.code === value.trim()}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(i)}
                onMouseEnter={() => setHi(i)}
                className={`w-full px-3 py-2 text-left text-sm ${i === hi ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/20 dark:text-accent-300' : 'text-foreground-secondary'}`}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-mono font-semibold">{x.code}</span>
                  <span className="shrink-0 text-xs">{t('productAddons.gstSlab', { rate: x.rate })}</span>
                </span>
                {/* i18n-keys: admin.commerce.productAddons.sacCodes.* */}
                <span className="block text-xs text-foreground-muted">{t(`productAddons.sacCodes.${x.code}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AddonCard({
  addon,
  index,
  count,
  state,
  disabled,
}: {
  addon: ProductAddon
  index: number
  count: number
  state: ProductAddonsState
  disabled?: boolean
}) {
  const t = useTranslations('admin.commerce')
  const { leaves } = state
  const warranty = addon.kind === 'warranty'
  const uid = useId()
  const set = (patch: Partial<ProductAddon>) => state.update(all => all.map(x => (x === addon ? { ...x, ...patch } : x)))
  const swap = (d: number) =>
    state.update(all => {
      const same = all.filter(x => x.kind === addon.kind)
      const a = same[index]
      const b = same[index + d]
      if (!b) return all
      return all.map(x => (x === a ? b : x === b ? a : x))
    })
  const remove = () => state.update(all => all.filter(x => x !== addon))
  const productGst = state.productGst
  const rate = addon.gst_from_product && productGst != null ? productGst : addon.gst_rate
  const exGst = rate >= 0 ? Math.round((addon.price / (1 + rate / 100)) * 100) / 100 : addon.price
  const slabs = (ADDON_GST_SLABS as readonly number[]).includes(addon.gst_rate) || !Number.isFinite(addon.gst_rate) ? [...ADDON_GST_SLABS] : [...ADDON_GST_SLABS, addon.gst_rate].sort((a, b) => a - b)
  const label = warranty ? coverText((k, v) => t(`productAddons.${k}`, v), addon.duration_months) : null
  const rows = (f: Parameters<typeof withRows>[3]) => set(withRows(addon, leaves, addon.applies_to_all, f))
  return (
    <div className="rounded-lg border border-border-default p-3 space-y-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <FormField label={t(warranty ? 'productAddons.planName' : 'productAddons.serviceName')} htmlFor={`${uid}-name`}>
          <TextInput
            id={`${uid}-name`}
            value={addon.name}
            disabled={disabled}
            maxLength={160}
            onChange={e => set({ name: e.target.value })}
            placeholder={t(warranty ? 'productAddons.planNamePlaceholder' : 'productAddons.serviceNamePlaceholder')}
          />
          </FormField>
        </div>
        <div className="flex h-control shrink-0 items-center gap-0.5 self-end">
          <button type="button" title={t('productAddons.moveUp')} aria-label={t('productAddons.moveUp')} disabled={disabled || index === 0} onClick={() => swap(-1)} className={iconBtn}>
            <ChevronUp className="h-4 w-4" />
          </button>
          <button type="button" title={t('productAddons.moveDown')} aria-label={t('productAddons.moveDown')} disabled={disabled || index === count - 1} onClick={() => swap(1)} className={iconBtn}>
            <ChevronDown className="h-4 w-4" />
          </button>
          <button type="button" title={t('productAddons.remove')} aria-label={t('productAddons.remove')} disabled={disabled} onClick={remove} className="p-1.5 text-foreground-muted hover:text-red-500">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <FormField label={t('productAddons.description')} htmlFor={`${uid}-desc`}>
        <TextArea id={`${uid}-desc`} rows={2} value={addon.description ?? ''} disabled={disabled} maxLength={2000} onChange={e => set({ description: e.target.value })} className="resize-y" />
      </FormField>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <FormField label={t('productAddons.price')} htmlFor={`${uid}-price`} hint={t('productAddons.exGst', { amount: Number.isFinite(exGst) ? exGst.toFixed(2) : '0.00' })}>
          <MoneyInput id={`${uid}-price`} min={0} value={Number.isFinite(addon.price) ? addon.price : ''} disabled={disabled} onChange={e => set({ price: num(e.target.value) })} />
        </FormField>
        {warranty && (
          <FormField label={t('productAddons.months')} htmlFor={`${uid}-months`} hint={label ? t('productAddons.coverPreview', { label }) : undefined}>
            <NumberInput
              id={`${uid}-months`}
              min={1}
              max={240}
              step={1}
              value={addon.duration_months ?? ''}
              disabled={disabled}
              onChange={e => set({ duration_months: Number.isFinite(num(e.target.value)) ? num(e.target.value) : null })}
            />
          </FormField>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-foreground-secondary">{t('productAddons.taxMode')}</span>
          <SegmentedControl
            ariaLabel={t('productAddons.taxMode')}
            value={addon.gst_from_product ? 'product' : 'own'}
            onChange={v => !disabled && set({ gst_from_product: v === 'product' })}
            options={[
              { value: 'product', label: t('productAddons.taxProduct') },
              { value: 'own', label: t('productAddons.taxOwn') },
            ]}
          />
        </div>
        {addon.gst_from_product ? (
          <p className="text-xs text-foreground-muted">
            {productGst != null
              ? t('productAddons.taxProductHint', { rate: productGst, hsn: state.productHsn?.trim() || t('productAddons.noHsn') })
              : t('productAddons.taxProductUnset')}
            {warranty && ` ${t('productAddons.taxWarrantyNote')}`}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="col-span-2">
              <FormField label={t('productAddons.sac')} htmlFor={`${uid}-sac`} hint={t('productAddons.sacHint')}>
                <SacField
                  id={`${uid}-sac`}
                  kind={addon.kind}
                  name={addon.name}
                  value={addon.hsn_code ?? ''}
                  disabled={disabled}
                  onChange={code => set({ hsn_code: code })}
                  onPick={(code, r) => set({ hsn_code: code, gst_rate: r })}
                />
              </FormField>
            </div>
            <AdminSelect
              id={`${uid}-gst`}
              label={t('productAddons.gst')}
              value={String(addon.gst_rate)}
              disabled={disabled}
              onChange={v => set({ gst_rate: Number(v) })}
              options={slabs.map(r => ({ value: String(r), label: t('productAddons.gstSlab', { rate: r }) }))}
            />
          </div>
        )}
      </div>
      {warranty && (
        <div className="max-w-xs">
          <AdminSelect
            id={`${uid}-type`}
            label={t('productAddons.coverType')}
            value={addon.cover_type ?? 'warranty'}
            disabled={disabled}
            onChange={v => set({ cover_type: v === 'guarantee' ? 'guarantee' : 'warranty' })}
            options={[
              { value: 'warranty', label: t('productAddons.typeWarranty') },
              { value: 'guarantee', label: t('productAddons.typeGuarantee') },
            ]}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Toggle size="sm" checked={addon.per_unit} disabled={disabled} onChange={v => set({ per_unit: v })} ariaLabel={t('productAddons.perUnit')} />
          <span>
            {t('productAddons.perUnit')} <span className="text-xs text-foreground-muted">{t('productAddons.perUnitHint')}</span>
          </span>
        </span>
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Toggle size="sm" checked={addon.is_active} disabled={disabled} onChange={v => set({ is_active: v })} ariaLabel={t('productAddons.active')} />
          {t('productAddons.active')}
        </span>
      </div>
      {leaves.length > 0 && (
        <div className="space-y-2 border-t border-border-default pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Toggle
                size="sm"
                checked={addon.applies_to_all}
                disabled={disabled}
                onChange={v => set(withRows(addon, leaves, v, (_l, cur) => cur))}
                ariaLabel={t('productAddons.appliesAll')}
              />
              {t('productAddons.appliesAll')}
            </span>
            <div className="flex gap-2">
              <FormButton type="button" variant="secondary" disabled={disabled} onClick={() => rows((_l, c) => ({ ...c, enabled: true }))}>
                {t('productAddons.allOn')}
              </FormButton>
              <FormButton type="button" variant="secondary" disabled={disabled} onClick={() => rows((_l, c) => ({ ...c, enabled: false }))}>
                {t('productAddons.allOff')}
              </FormButton>
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border-default">
            <table className="w-full text-sm">
              <thead className="bg-surface-secondary/50 text-xs text-foreground-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{t('productAddons.variant')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('productAddons.sku')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('productAddons.offered')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('productAddons.priceOverride')}</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map(l => {
                  const r = rowState(addon, l)
                  const name = l.sub_variant_name ? `${l.variant_name} / ${l.sub_variant_name}` : l.variant_name
                  return (
                    <tr key={`${l.variant_id}|${l.sub_variant_id ?? ''}`} className="border-t border-border-default">
                      <td className="px-3 py-2 text-foreground">{name}</td>
                      <td className="px-3 py-2 text-xs text-foreground-muted">{l.sku || l.variant_sku || ''}</td>
                      <td className="px-3 py-2">
                        <Toggle size="sm" checked={r.enabled} disabled={disabled} ariaLabel={name} onChange={v => rows((x, c) => (x === l ? { ...c, enabled: v } : c))} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="max-w-[9rem]">
                          <MoneyInput
                            min={0}
                            value={r.price ?? ''}
                            disabled={disabled || !r.enabled}
                            placeholder={Number.isFinite(addon.price) ? String(addon.price) : ''}
                            onChange={e => rows((x, c) => (x === l ? { ...c, price: e.target.value === '' ? null : num(e.target.value) } : c))}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/** The Services / Warranty tab body for one kind. */
export function ProductAddonsEditor({
  kind,
  state: loaded,
  disabled,
  productGst,
  productHsn,
}: {
  kind: AddonKind
  state: ProductAddonsState
  disabled?: boolean
  /** The form's current GST rate and HSN, ahead of the saved ones. */
  productGst?: number | null
  productHsn?: string | null
}) {
  const t = useTranslations('admin.commerce')
  const state: ProductAddonsState = {
    ...loaded,
    productGst: productGst != null && Number.isFinite(productGst) ? productGst : loaded.productGst,
    productHsn: productHsn ?? loaded.productHsn,
  }
  const mine = state.addons.filter(a => a.kind === kind)
  const problem = useMemo(() => {
    try {
      normaliseAddons(state.addons)
      return null
    } catch (e: any) {
      return e?.message || 'Invalid'
    }
  }, [state.addons])
  if (state.loading)
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-secondary" />
        <div className="h-40 animate-pulse rounded-lg bg-surface-secondary" />
        <div className="h-40 animate-pulse rounded-lg bg-surface-secondary" />
      </div>
    )
  if (state.error) return <p className="text-sm text-red-600">{t('productAddons.loadFailed', { error: state.error })}</p>
  return (
    <div className="space-y-3">
      <p className="text-xs text-foreground-muted">{t(kind === 'warranty' ? 'productAddons.warrantyIntro' : 'productAddons.servicesIntro')}</p>
      {mine.length === 0 && <p className="text-xs text-foreground-muted">{t(kind === 'warranty' ? 'productAddons.noWarranty' : 'productAddons.noServices')}</p>}
      {mine.map((a, i) => (
        <AddonCard key={a.id ?? `new-${i}-${state.addons.indexOf(a)}`} addon={a} index={i} count={mine.length} state={state} disabled={disabled} />
      ))}
      {problem && <p className="text-xs text-red-600">{problem}</p>}
      <FormButton
        type="button"
        variant="secondary"
        icon={Plus}
        disabled={disabled || mine.length >= ADDON_MAX_PER_KIND}
        onClick={() => state.update(all => [...all, blank(kind)])}
      >
        {t(kind === 'warranty' ? 'productAddons.addWarranty' : 'productAddons.addService')}
      </FormButton>
    </div>
  )
}
