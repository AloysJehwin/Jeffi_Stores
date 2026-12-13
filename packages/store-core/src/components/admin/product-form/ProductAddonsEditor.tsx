'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { MoneyInput, NumberInput, TextArea, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import {
  ADDON_DEFAULT_GST,
  ADDON_DEFAULT_SAC,
  ADDON_MAX_PER_KIND,
  coverText,
  normaliseAddons,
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
  touched: boolean
  update: (fn: (a: ProductAddon[]) => ProductAddon[]) => void
}

const labelCls = 'mb-1.5 block text-xs font-medium text-foreground-secondary'
const iconBtn = 'p-1.5 text-foreground-muted hover:text-foreground disabled:opacity-30'
const textBtn =
  'inline-flex h-control items-center justify-center rounded-lg border border-border-default px-2 text-xs text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40'

/** One editor state for both kinds: loads the add-ons once and tracks whether the user touched them. */
export function useProductAddons(productId: string | null | undefined, draftId: string | null | undefined, onChange: () => void): ProductAddonsState {
  const [loading, setLoading] = useState(!!productId)
  const [error, setError] = useState<string | null>(null)
  const [addons, setAddons] = useState<ProductAddon[]>([])
  const [leaves, setLeaves] = useState<AddonLeaf[]>([])
  const [basePrice, setBasePrice] = useState<number | null>(null)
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
  return { loading, error, addons, leaves, basePrice, touched, update }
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
  const exGst = addon.gst_rate >= 0 ? Math.round((addon.price / (1 + addon.gst_rate / 100)) * 100) / 100 : addon.price
  const label = warranty ? coverText((k, v) => t(`productAddons.${k}`, v), addon.duration_months) : null
  const rows = (f: Parameters<typeof withRows>[3]) => set(withRows(addon, leaves, addon.applies_to_all, f))
  return (
    <div className="rounded-lg border border-border-default p-3 space-y-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <label className={labelCls}>{t(warranty ? 'productAddons.planName' : 'productAddons.serviceName')}</label>
          <TextInput
            value={addon.name}
            disabled={disabled}
            maxLength={160}
            onChange={e => set({ name: e.target.value })}
            placeholder={t(warranty ? 'productAddons.planNamePlaceholder' : 'productAddons.serviceNamePlaceholder')}
          />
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
      <div>
        <label className={labelCls}>{t('productAddons.description')}</label>
        <TextArea rows={2} value={addon.description ?? ''} disabled={disabled} maxLength={2000} onChange={e => set({ description: e.target.value })} className="resize-y" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className={labelCls}>{t('productAddons.price')}</label>
          <MoneyInput min={0} value={Number.isFinite(addon.price) ? addon.price : ''} disabled={disabled} onChange={e => set({ price: num(e.target.value) })} />
          <p className="mt-1 text-xs text-foreground-muted">{t('productAddons.exGst', { amount: Number.isFinite(exGst) ? exGst.toFixed(2) : '0.00' })}</p>
        </div>
        <div>
          <label className={labelCls}>{t('productAddons.gst')}</label>
          <NumberInput min={0} max={40} step="0.01" value={Number.isFinite(addon.gst_rate) ? addon.gst_rate : ''} disabled={disabled} onChange={e => set({ gst_rate: num(e.target.value) })} />
        </div>
        <div>
          <label className={labelCls}>{t('productAddons.sac')}</label>
          <TextInput value={addon.hsn_code ?? ''} disabled={disabled} maxLength={20} onChange={e => set({ hsn_code: e.target.value })} />
        </div>
        {warranty && (
          <div>
            <label className={labelCls}>{t('productAddons.months')}</label>
            <NumberInput
              min={1}
              max={240}
              step={1}
              value={addon.duration_months ?? ''}
              disabled={disabled}
              onChange={e => set({ duration_months: Number.isFinite(num(e.target.value)) ? num(e.target.value) : null })}
            />
            {label && <p className="mt-1 text-xs text-foreground-muted">{t('productAddons.coverPreview', { label })}</p>}
          </div>
        )}
      </div>
      {warranty && (
        <div className="max-w-xs">
          <label className={labelCls}>{t('productAddons.coverType')}</label>
          <select
            value={addon.cover_type ?? 'warranty'}
            disabled={disabled}
            onChange={e => set({ cover_type: e.target.value === 'guarantee' ? 'guarantee' : 'warranty' })}
            className={fieldInputCls}
          >
            <option value="warranty">{t('productAddons.typeWarranty')}</option>
            <option value="guarantee">{t('productAddons.typeGuarantee')}</option>
          </select>
        </div>
      )}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Toggle size="sm" checked={addon.per_unit} disabled={disabled} onChange={v => set({ per_unit: v })} label={t('productAddons.perUnit')} />
          <span>
            {t('productAddons.perUnit')} <span className="text-xs text-foreground-muted">{t('productAddons.perUnitHint')}</span>
          </span>
        </span>
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Toggle size="sm" checked={addon.is_active} disabled={disabled} onChange={v => set({ is_active: v })} label={t('productAddons.active')} />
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
                label={t('productAddons.appliesAll')}
              />
              {t('productAddons.appliesAll')}
            </span>
            <div className="flex gap-1">
              <button type="button" disabled={disabled} onClick={() => rows((_l, c) => ({ ...c, enabled: true }))} className={textBtn}>
                {t('productAddons.allOn')}
              </button>
              <button type="button" disabled={disabled} onClick={() => rows((_l, c) => ({ ...c, enabled: false }))} className={textBtn}>
                {t('productAddons.allOff')}
              </button>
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
                        <Toggle size="sm" checked={r.enabled} disabled={disabled} label={name} onChange={v => rows((x, c) => (x === l ? { ...c, enabled: v } : c))} />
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
export function ProductAddonsEditor({ kind, state, disabled }: { kind: AddonKind; state: ProductAddonsState; disabled?: boolean }) {
  const t = useTranslations('admin.commerce')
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
      <button
        type="button"
        disabled={disabled || mine.length >= ADDON_MAX_PER_KIND}
        onClick={() => state.update(all => [...all, blank(kind)])}
        className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm font-medium text-foreground hover:bg-surface-secondary disabled:opacity-40"
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t(kind === 'warranty' ? 'productAddons.addWarranty' : 'productAddons.addService')}
      </button>
    </div>
  )
}
