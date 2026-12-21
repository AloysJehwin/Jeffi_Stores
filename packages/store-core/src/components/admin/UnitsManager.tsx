'use client'

import { useEffect, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { badgeCls } from '@/components/admin/kit/tones'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveHold, useLiveRefresh } from '@/lib/client/live-refresh'
import UnitRulesPanel, { ProductUnitRule } from '@/components/admin/UnitRulesPanel'
import BaseUnitForm, { BaseUnitRow } from '@/components/admin/BaseUnitForm'
import AdminSelect from '@/components/admin/AdminSelect'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { type ProductUnit } from '@/components/admin/BaseUnitForm'
import { Dimension, DIMENSION_LABEL, UNITS, computeAreaFactor, computeVolumeFactor } from '@/lib/catalog/units'

export interface UnitLoadedInfo {
  unitKey: string
  displayLabel: string | null
  dimension: Dimension | null
  inherited: boolean
}

interface Props {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  basePrice?: number | string | null
  onUnitLoaded?: (info: UnitLoadedInfo) => void
  isDraft?: boolean
  /** The product draft being edited (sent as ?draft=). */
  draftId?: string | null
  readOnly?: boolean
  /** Overrides the right-hand hint — used when this unit acts as a fallback for a deeper grain. */
  roleNote?: string
}

const inputCls =
  'px-2 py-1.5 border border-border-secondary rounded bg-surface text-foreground text-sm focus:ring-1 focus:ring-accent-500 w-full h-control'
const lockedCls =
  'flex items-center px-2 border border-border-secondary rounded bg-surface-secondary text-foreground-muted text-sm w-full h-control cursor-not-allowed select-none'

type FormMode = 'base' | 'extra' | null

export default function UnitsManager({
  productId,
  variantId,
  subVariantId,
  basePrice,
  onUnitLoaded,
  isDraft = false,
  draftId = null,
  readOnly = false,
  roleNote,
}: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const { showToast, showConfirm } = useToast()

  const scope = subVariantId ? 'subVariant' : variantId ? 'variant' : 'product'

  // On a 409 the unit change was blocked by existing stock. Offer to wipe stock on
  // publish (serials, shelf, batches -> 0) and retry the same request with override.
  async function confirmOverride(reason: string): Promise<boolean> {
    return showConfirm({
      title: t('units.override.title'),
      message: t(`units.override.message.${scope}`, { reason }),
      confirmText: t('units.override.confirm'),
      cancelText: t('units.override.keep'),
      type: 'danger',
    })
  }
  const canWrite = useCanWrite('inventory')
  const [allUnits, setAllUnits] = useState<ProductUnit[]>([])
  const [inherited, setInherited] = useState(false)
  const [inheritedFrom, setInheritedFrom] = useState<'product' | 'variant' | null>(null)
  const [rules, setRules] = useState<ProductUnitRule[]>([])
  const [loading, setLoading] = useState(true)
  const [formMode, setFormMode] = useState<FormMode>(null)
  const [editingExtraId, setEditingExtraId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const draftBasePath = isDraft ? `/api/admin/products/${productId}/draft/units` : null
  // Scope params plus the draft being edited (several can be open on one product).
  const draftQs = (() => {
    const q = new URLSearchParams()
    if (subVariantId) q.set('sub_variant_id', subVariantId)
    if (variantId) q.set('variant_id', variantId)
    if (draftId) q.set('draft', draftId)
    const s = q.toString()
    return s ? `?${s}` : ''
  })()
  const baseUrl = isDraft
    ? `${draftBasePath}${draftQs}`
    : subVariantId
      ? `/api/admin/products/${productId}/variants/${variantId}/sub-variants/${subVariantId}/units`
      : variantId
        ? `/api/admin/products/${productId}/variants/${variantId}/units`
        : `/api/admin/products/${productId}/units`
  // For [unitId] routes (PATCH/DELETE), use the path without query params
  // But include scope params so DELETE knows which scope to clear
  const unitUrl = (unitId: string) =>
    isDraft
      ? `${draftBasePath}/${unitId}${draftQs}`
      : `${baseUrl}/${unitId}`
  const isVariantScope = !!variantId && !subVariantId
  const isSubVariantScope = !!subVariantId

  // Base unit form state
  const [draftUnit, setDraftUnit] = useState('')
  const [draftDimension, setDraftDimension] = useState<Dimension>('count')
  const [draftLabel, setDraftLabel] = useState('')
  const [draftFactor, setDraftFactor] = useState('')
  const [draftMinQty, setDraftMinQty] = useState('1')
  const [draftMaxQty, setDraftMaxQty] = useState('')
  const [draftQtyStep, setDraftQtyStep] = useState('1')
  const [isCustomUnit, setIsCustomUnit] = useState(false)
  const [customDimUnit, setCustomDimUnit] = useState('m')
  const [customLength, setCustomLength] = useState('')
  const [customWidth, setCustomWidth] = useState('')
  const [customHeight, setCustomHeight] = useState('')

  // Extra count-unit form state
  const [extraUnit, setExtraUnit] = useState('')
  const [extraFactor, setExtraFactor] = useState('')
  const [extraLabel, setExtraLabel] = useState('')
  const [extraMinQty, setExtraMinQty] = useState('1')
  const [extraMaxQty, setExtraMaxQty] = useState('')
  const [isCustomExtra, setIsCustomExtra] = useState(false)

  // Names an additional unit can't reuse in this scope: the default unit and the other extras.
  function takenUnitNames(): Map<string, 'added' | 'default'> {
    const taken = new Map<string, 'added' | 'default'>()
    const base = allUnits.find(u => u.is_base) ?? allUnits[0] ?? null
    if (!inherited) for (const u of allUnits) if (u.id !== base?.id && u.id !== editingExtraId) taken.set(u.unit.toLowerCase(), 'added')
    if (base) taken.set(base.unit.toLowerCase(), 'default')
    return taken
  }

  async function load(quiet = false) {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch(baseUrl, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        const units: ProductUnit[] = data.units || []
        const isInherited = data.inherited ?? false
        setAllUnits(units)
        setInherited(isInherited)
        setInheritedFrom(data.inherited_from ?? null)
        setRules(data.rules || [])
        // The set's default: the flagged base, else its first row (the resolver's order).
        const base = units.find(u => u.is_base) ?? units[0] ?? null
        onUnitLoaded?.({
          unitKey: base?.unit ?? '',
          displayLabel: base?.display_label ?? null,
          dimension: (base?.dimension as Dimension) ?? null,
          inherited: isInherited,
        })
      }
    } catch {
      /* keep what is shown */
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [productId, variantId, subVariantId])
  useLiveHold(formMode !== null)
  useLiveRefresh(() => {
    if (formMode === null && !saving) void load(true)
  })

  function resetCustomFields(dimUnit?: string) {
    setIsCustomUnit(false)
    setCustomDimUnit(dimUnit ?? 'm')
    setCustomLength('')
    setCustomWidth('')
    setCustomHeight('')
  }

  function defaultDimUnit(dim: Dimension): string {
    if (dim === 'weight') return 'kg'
    if (dim === 'volume') return 'L'
    return 'm'
  }

  function openBaseEdit(u?: ProductUnit) {
    if (u) {
      setDraftDimension(u.dimension)
      setDraftUnit(u.unit)
      setDraftLabel(u.display_label || '')
      setDraftFactor(String(parseFloat(String(u.factor)) || ''))
      setDraftMinQty(u.min_qty != null ? String(Number(u.min_qty)) : '1')
      setDraftMaxQty(u.max_qty != null ? String(Number(u.max_qty)) : '')
      setDraftQtyStep(u.qty_step != null ? String(Number(u.qty_step)) : '1')
      if (u.conversion_meta?.custom_unit) {
        const m = u.conversion_meta
        setIsCustomUnit(true)
        setCustomDimUnit(m.dim_unit || defaultDimUnit(u.dimension))
        setCustomLength(m.length != null ? String(m.length) : '')
        setCustomWidth(m.width != null ? String(m.width) : '')
        setCustomHeight(m.height != null ? String(m.height) : '')
      } else {
        resetCustomFields(defaultDimUnit(u.dimension))
      }
    } else {
      setDraftUnit('')
      setDraftDimension('count')
      setDraftLabel('')
      setDraftFactor('')
      setDraftMinQty('1')
      setDraftMaxQty('')
      setDraftQtyStep('1')
      resetCustomFields()
    }
    setFormMode('base')
  }

  function openExtraEdit(u?: ProductUnit) {
    if (u) {
      setExtraUnit(u.unit)
      setIsCustomExtra(!UNITS.count.some(d => d.key === u.unit))
      setExtraFactor(String(parseFloat(String(u.factor)) || ''))
      setExtraLabel(u.display_label || '')
      setExtraMinQty(u.min_qty != null ? String(Number(u.min_qty)) : '1')
      setExtraMaxQty(u.max_qty != null ? String(Number(u.max_qty)) : '')
      setEditingExtraId(u.id)
    } else {
      setExtraUnit('')
      setIsCustomExtra(false)
      setExtraFactor('')
      setExtraLabel('')
      setExtraMinQty('1')
      setExtraMaxQty('')
      setEditingExtraId(null)
    }
    setFormMode('extra')
  }

  function handleExtraUnitChange(v: string) {
    if (v === '__custom') {
      setExtraUnit('')
      setIsCustomExtra(true)
      setExtraFactor('')
      return
    }
    setIsCustomExtra(false)
    setExtraUnit(v)
    const def = UNITS.count.find(u => u.key === v)
    setExtraFactor(def?.multiplier != null ? String(def.multiplier) : '')
  }

  function handleDimensionChange(v: string) {
    const dim = v as Dimension
    setDraftDimension(dim)
    setDraftUnit('')
    setDraftFactor('')
    if (dim === 'count') setDraftQtyStep('1')
    resetCustomFields(defaultDimUnit(dim))
  }

  function handleUnitChange(v: string) {
    if (v === '__custom') {
      setDraftUnit('')
      setIsCustomUnit(true)
      setDraftFactor('')
      return
    }
    setIsCustomUnit(false)
    setCustomLength('')
    setCustomWidth('')
    setCustomHeight('')
    setDraftUnit(v)
    const def = (UNITS[draftDimension] || []).find(u => u.key === v)
    if (def?.multiplier != null) setDraftFactor(String(def.multiplier))
    else setDraftFactor('')
  }

  function computeCustomFactor(): { factor: number; meta: object } | null {
    try {
      if (draftDimension === 'area') {
        const l = parseFloat(customLength),
          w = parseFloat(customWidth)
        if (!Number.isFinite(l) || l <= 0 || !Number.isFinite(w) || w <= 0) return null
        const baseUnit = UNITS.area.find(u => u.isSiBase)!
        return {
          factor: computeAreaFactor({ length: l, width: w, dim_unit: customDimUnit }, baseUnit.key),
          meta: { custom_unit: true, dim_unit: customDimUnit, length: l, width: w },
        }
      }
      if (draftDimension === 'volume') {
        const l = parseFloat(customLength),
          w = parseFloat(customWidth),
          h = parseFloat(customHeight)
        if (!Number.isFinite(l) || l <= 0 || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null
        const baseUnit = UNITS.volume.find(u => u.isSiBase)!
        return {
          factor: computeVolumeFactor({ length: l, width: w, height: h, dim_unit: customDimUnit }, baseUnit.key),
          meta: { custom_unit: true, dim_unit: customDimUnit, length: l, width: w, height: h },
        }
      }
      if (draftDimension === 'length') {
        const val = parseFloat(customLength)
        if (!Number.isFinite(val) || val <= 0) return null
        const src = UNITS.length.find(u => u.key === customDimUnit)!
        return { factor: val * (src.toSi ?? 1), meta: { custom_unit: true, dim_unit: customDimUnit, length: val } }
      }
      if (draftDimension === 'weight') {
        const val = parseFloat(customLength)
        if (!Number.isFinite(val) || val <= 0) return null
        const src = UNITS.weight.find(u => u.key === customDimUnit)!
        return { factor: val * (src.toSi ?? 1), meta: { custom_unit: true, dim_unit: customDimUnit, length: val } }
      }
    } catch {
      /* fall through */
    }
    return null
  }

  // Gives this variant / sub-variant its own set: a copy of the one it inherits, edited from there.
  async function handleOverride() {
    setSaving(true)
    try {
      const res = await fetch(baseUrl, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'override' }),
      })
      if (!res.ok) {
        showToast((await res.json().catch(() => ({}))).error || t('units.errors.override'), 'error')
        return
      }
      await load(true)
    } finally {
      setSaving(false)
    }
  }

  // Drops this variant's / sub-variant's own set; it inherits again.
  async function handleResetBase() {
    const title = subVariantId ? t('units.reset.titleVariant') : t('units.reset.titleProduct')
    if (!(await showConfirm({ title, message: t(`units.reset.message.${scope}`), confirmText: t('units.reset.confirm'), type: 'danger' }))) return
    const send = (override: boolean) =>
      fetch(baseUrl, {
        method: 'DELETE',
        credentials: 'include',
        ...(isDraft
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true, ...(override ? { override: true } : {}) }) }
          : {}),
      })
    setSaving(true)
    try {
      let res = await send(false)
      let data = await res.json().catch(() => ({}))
      if (res.status === 409 && data.canOverride) {
        if (!(await confirmOverride(data.error))) return
        res = await send(true)
        data = await res.json().catch(() => ({}))
      }
      if (!res.ok) {
        showToast(data.error || t('units.errors.reset'), 'error')
        return
      }
      await load(true)
    } finally {
      setSaving(false)
    }
  }

  async function makeDefault(u: ProductUnit) {
    setDeletingId(u.id)
    try {
      const res = await fetch(unitUrl(u.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ is_base: true }),
      })
      if (!res.ok) {
        showToast((await res.json().catch(() => ({}))).error || t('units.errors.changeDefault'), 'error')
        return
      }
      showToast(t('units.nowDefault', { name: u.display_label || u.unit }), 'success')
      await load(true)
    } finally {
      setDeletingId(null)
    }
  }

  async function handleDeleteExtra(u: ProductUnit) {
    const message = t(`units.delete.message.${scope}`, { name: u.display_label || u.unit })
    if (!(await showConfirm({ title: t('units.delete.title'), message, confirmText: tc('actions.delete'), type: 'danger' }))) return
    setDeletingId(u.id)
    try {
      const res = await fetch(unitUrl(u.id), { method: 'DELETE', credentials: 'include' })
      if (!res.ok) {
        showToast((await res.json().catch(() => ({}))).error || t('units.errors.delete'), 'error')
        return
      }
      await load(true)
    } finally {
      setDeletingId(null)
    }
  }

  async function handleSaveBase() {
    const key = draftUnit.trim()
    if (!key) {
      showToast(t('units.errors.nameRequired'), 'error')
      return
    }

    const baseUnit = allUnits.find(u => u.is_base) ?? (isVariantScope || isSubVariantScope ? null : allUnits[0] ?? null)

    let factorNum: number
    let conversionMeta: object | null = null

    if (isCustomUnit && draftDimension !== 'count') {
      const result = computeCustomFactor()
      if (!result) {
        showToast(t('units.errors.measurements'), 'error')
        return
      }
      factorNum = result.factor
      conversionMeta = result.meta
    } else if (draftDimension === 'count') {
      factorNum = parseFloat(draftFactor)
      if (!Number.isFinite(factorNum) || factorNum <= 0) {
        showToast(t('units.errors.factor'), 'error')
        return
      }
    } else {
      factorNum = 1
    }

    const minQty = parseFloat(draftMinQty)
    const maxQty = draftMaxQty.trim() ? parseFloat(draftMaxQty) : null
    const qtyStep = draftDimension === 'count' ? 1 : parseFloat(draftQtyStep)
    if (!Number.isFinite(minQty) || minQty <= 0) {
      showToast(t('units.errors.minQty'), 'error')
      return
    }
    if (maxQty !== null && (!Number.isFinite(maxQty) || maxQty < minQty)) {
      showToast(t('units.errors.maxQty'), 'error')
      return
    }
    if (!Number.isFinite(qtyStep) || qtyStep <= 0) {
      showToast(t('units.errors.qtyStep'), 'error')
      return
    }

    const payload = {
      unit: key,
      factor: factorNum,
      dimension: draftDimension,
      display_label: draftLabel || null,
      conversion_meta: conversionMeta,
      min_qty: minQty,
      max_qty: maxQty,
      qty_step: qtyStep,
    }

    const send = (override: boolean) =>
      baseUnit && !inherited
        ? fetch(unitUrl(baseUnit.id), {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, ...(override ? { override: true } : {}) }),
          })
        : fetch(baseUrl, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, is_base: true, ...(override ? { override: true } : {}) }),
          })

    setSaving(true)
    try {
      let res = await send(false)
      let data = await res.json()
      if (res.status === 409 && data.canOverride) {
        if (!(await confirmOverride(data.error))) return
        res = await send(true)
        data = await res.json()
      }
      if (!res.ok) {
        showToast(data.error || t('units.errors.save'), 'error')
        return
      }
      setFormMode(null)
      await load(true)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveExtra() {
    const key = extraUnit.trim()
    if (!key) {
      showToast(t('units.errors.nameRequired'), 'error')
      return
    }
    const clash = takenUnitNames().get(key.toLowerCase())
    if (clash) {
      showToast(clash === 'default' ? t('units.errors.alreadyDefault', { unit: key }) : t('units.errors.alreadyAdded', { unit: key }), 'error')
      return
    }

    const factorNum = parseFloat(extraFactor)
    if (!Number.isFinite(factorNum) || factorNum <= 0) {
      showToast(t('units.errors.pcsCount'), 'error')
      return
    }
    const minQty = parseFloat(extraMinQty)
    const maxQty = extraMaxQty.trim() ? parseFloat(extraMaxQty) : null
    if (!Number.isFinite(minQty) || minQty <= 0) {
      showToast(t('units.errors.minQty'), 'error')
      return
    }
    if (maxQty !== null && (!Number.isFinite(maxQty) || maxQty < minQty)) {
      showToast(t('units.errors.maxQty'), 'error')
      return
    }

    const payload = {
      unit: key,
      factor: factorNum,
      dimension: 'count',
      display_label: extraLabel || null,
      min_qty: minQty,
      max_qty: maxQty,
      qty_step: 1,
    }

    setSaving(true)
    try {
      const res = editingExtraId
        ? await fetch(unitUrl(editingExtraId), {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(baseUrl, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, is_base: false }),
          })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('units.errors.save'), 'error')
        return
      }
      setFormMode(null)
      setEditingExtraId(null)
      await load(true)
    } finally {
      setSaving(false)
    }
  }

  if (loading)
    return (
      <div className="py-3">
        <LoadingLines lines={3} />
      </div>
    )

  if (readOnly || !canWrite) {
    const baseUnit = allUnits.find(u => u.is_base) ?? (isVariantScope || isSubVariantScope ? null : allUnits[0] ?? null)
    const extras = allUnits.filter(u => !u.is_base)
    if (!baseUnit) return <p className="text-xs text-foreground-muted py-2">{t('units.noneConfigured')}</p>
    return (
      <div className="space-y-1 text-sm">
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">{baseUnit.display_label || baseUnit.unit}</span>
          <span className="text-xs text-foreground-muted">({baseUnit.dimension})</span>
          {baseUnit.factor && Number(baseUnit.factor) !== 1 && (
            <span className="text-xs text-foreground-muted">× {baseUnit.factor}</span>
          )}
          <span className="text-[10px] px-1.5 py-0.5 bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 rounded">
            {t('units.base')}
          </span>
        </div>
        {extras.map((u, i) => (
          <div key={i} className="flex items-center gap-2 text-foreground-secondary">
            <span>{u.display_label || u.unit}</span>
            <span className="text-xs text-foreground-muted">× {u.factor}</span>
          </div>
        ))}
      </div>
    )
  }

  // The set in force wins whole: its flagged base, else its first row, is the default.
  const baseUnit = allUnits.find(u => u.is_base) ?? allUnits[0] ?? null
  // Inherited units belong to the parent: listed read-only until this scope overrides them.
  const extraCountUnits = allUnits.filter(u => u.id !== baseUnit?.id && u.dimension === 'count')
  const showExtraSection = !baseUnit || baseUnit.dimension === 'count'
  const extraDimension = DIMENSION_LABEL[(baseUnit?.dimension as Dimension) || 'count'] ?? DIMENSION_LABEL.count
  const takenNames = takenUnitNames()
  const takenHint = (kind?: 'added' | 'default') =>
    kind === 'default' ? t('units.defaultUnit') : kind === 'added' ? t('units.alreadyAdded') : undefined
  const extraUnitOptions = [
    ...UNITS.count.map(d => ({ value: d.key, label: d.label, disabled: takenNames.has(d.key), hint: takenHint(takenNames.get(d.key)) })),
    { value: '__custom', label: t('units.custom') },
  ]
  const extraPredefined = !isCustomExtra && UNITS.count.find(u => u.key === extraUnit)?.multiplier != null

  const dimUnits = UNITS[draftDimension] || []
  const selectedDef = dimUnits.find(u => u.key === draftUnit)
  const isPredefined = selectedDef?.multiplier != null
  const showFactor = draftDimension === 'count' && !isCustomUnit
  const customMeasureUnits = draftDimension === 'weight' ? UNITS.weight : UNITS.length
  const customPreview = isCustomUnit && draftDimension !== 'count' ? computeCustomFactor() : null
  const customPreviewLabel =
    draftDimension === 'area' ? 'm²' : draftDimension === 'volume' ? 'L' : draftDimension === 'weight' ? 'kg' : 'm'

  return (
    <div className="border-t border-border-default pt-4 mt-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wide text-foreground-secondary flex items-center gap-2">
          {isSubVariantScope ? t('units.heading.subVariant') : isVariantScope ? t('units.heading.variant') : t('units.heading.product')}
          {(isVariantScope || isSubVariantScope) && inherited && (
            <span className={`${badgeCls('muted')} normal-case`}>
              {isSubVariantScope && inheritedFrom !== 'product' ? t('units.inheritedFrom.variant') : t('units.inheritedFrom.product')}
            </span>
          )}
        </h4>
        {formMode === null && (
          <span className="text-[10px] text-foreground-muted">
            {roleNote ??
              (isSubVariantScope
                ? inherited
                  ? t('units.note.subVariantInherited')
                  : t('units.note.subVariantOwn')
                : isVariantScope
                  ? inherited
                    ? t('units.note.variantInherited')
                    : t('units.note.variantOwn')
                  : t('units.note.product'))}
          </span>
        )}
      </div>

      {/* Base unit */}
      {formMode === 'base' ? (
        <BaseUnitForm
          draftUnit={draftUnit}
          setDraftUnit={setDraftUnit}
          draftDimension={draftDimension}
          draftLabel={draftLabel}
          setDraftLabel={setDraftLabel}
          draftFactor={draftFactor}
          setDraftFactor={setDraftFactor}
          draftMinQty={draftMinQty}
          setDraftMinQty={setDraftMinQty}
          draftMaxQty={draftMaxQty}
          setDraftMaxQty={setDraftMaxQty}
          draftQtyStep={draftQtyStep}
          setDraftQtyStep={setDraftQtyStep}
          isCustomUnit={isCustomUnit}
          customDimUnit={customDimUnit}
          setCustomDimUnit={setCustomDimUnit}
          customLength={customLength}
          setCustomLength={setCustomLength}
          customWidth={customWidth}
          setCustomWidth={setCustomWidth}
          customHeight={customHeight}
          setCustomHeight={setCustomHeight}
          dimUnits={dimUnits}
          isPredefined={isPredefined}
          showFactor={showFactor}
          customMeasureUnits={customMeasureUnits}
          customPreview={customPreview}
          customPreviewLabel={customPreviewLabel}
          baseUnit={baseUnit}
          inherited={inherited}
          handleDimensionChange={handleDimensionChange}
          handleUnitChange={handleUnitChange}
          saving={saving}
          onSave={handleSaveBase}
          onCancel={() => setFormMode(null)}
          inputCls={inputCls}
          lockedCls={lockedCls}
        />
      ) : baseUnit ? (
        <div className="space-y-2">
          <BaseUnitRow
            unit={baseUnit}
            basePrice={basePrice}
            isVariantScope={isVariantScope}
            isSubVariantScope={isSubVariantScope}
            inherited={inherited}
            saving={saving}
            onEdit={() => (inherited ? handleOverride() : openBaseEdit(baseUnit))}
            onReset={handleResetBase}
          />
          {!inherited && (
            <UnitRulesPanel
              productId={productId}
              unitId={baseUnit.id}
              unitVariantId={baseUnit.variant_id}
              rules={rules.filter(r => r.product_unit_id === baseUnit.id)}
              unitLabel={baseUnit.unit}
              onChanged={load}
            />
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between bg-surface border border-dashed border-border-default rounded-lg px-4 py-3">
          <div>
            <span className="text-xs text-foreground-muted italic">{t('units.noUnit')}</span>
            {(isVariantScope || isSubVariantScope) && (
              <span className="ml-2 text-xs text-foreground-muted">
                {isSubVariantScope ? t('units.inheritsFrom.variant') : t('units.inheritsFrom.product')}
              </span>
            )}
          </div>
          <button type="button" onClick={() => openBaseEdit()} className="text-xs text-accent-600 hover:underline">
            {t('units.setUnit')}
          </button>
        </div>
      )}

      {/* Additional count units */}
      {showExtraSection && (!inherited || isVariantScope || isSubVariantScope) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h5 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">
              {t('units.additional')}
              <span className="ml-1.5 text-[10px] font-normal normal-case text-foreground-muted/70">
                {t('units.additionalExample')}
              </span>
            </h5>
            {formMode !== 'extra' && !inherited && (
              <button
                type="button"
                onClick={() => openExtraEdit()}
                className="text-xs text-accent-600 hover:underline flex items-center gap-1"
              >
                <span className="text-base leading-none">+</span> {t('units.addUnit')}
              </button>
            )}
          </div>

          {extraCountUnits.length > 0 && (
            <div className="space-y-1.5">
              {extraCountUnits.map(u => (
                <div
                  key={u.id}
                  className="flex items-center justify-between bg-surface-elevated border border-border-default rounded-lg px-3 py-2"
                >
                  <div className="flex items-center gap-2 flex-wrap text-[11px]">
                    <span className="font-semibold text-foreground text-sm">{u.unit}</span>
                    <span className="text-border-secondary">·</span>
                    <span className="text-foreground-muted">
                      {t('units.pcs', { count: f.number(Number(u.factor), { maximumFractionDigits: 4 }) })}
                    </span>
                    {u.display_label && (
                      <>
                        <span className="text-border-secondary">·</span>
                        <span className="text-foreground-muted">&ldquo;{u.display_label}&rdquo;</span>
                      </>
                    )}
                    {u.min_qty != null && Number(u.min_qty) !== 1 && (
                      <>
                        <span className="text-border-secondary">·</span>
                        <span className="text-foreground-muted">{t('units.min', { value: Number(u.min_qty) })}</span>
                      </>
                    )}
                    {u.max_qty != null && (
                      <>
                        <span className="text-border-secondary">·</span>
                        <span className="text-foreground-muted">{t('units.max', { value: Number(u.max_qty) })}</span>
                      </>
                    )}
                  </div>
                  {!inherited && (
                  <div className="flex items-center gap-1 ml-2 shrink-0">
                    {!readOnly && (isDraft || !isSubVariantScope) && (
                      <button
                        type="button"
                        onClick={() => makeDefault(u)}
                        disabled={deletingId === u.id}
                        title={t('units.makeDefaultTitle')}
                        className="text-xs text-foreground-secondary hover:text-accent-600 hover:underline disabled:opacity-50"
                      >
                        {t('units.makeDefault')}
                      </button>
                    )}
                    <IconButton
                      icon={Pencil}
                      label={tc('actions.edit')}
                      size="sm"
                      onClick={() => {
                        setFormMode(null)
                        setTimeout(() => openExtraEdit(u), 0)
                      }}
                    />
                    <IconButton
                      icon={Trash2}
                      label={tc('actions.delete')}
                      variant="danger"
                      size="sm"
                      busy={deletingId === u.id}
                      onClick={() => handleDeleteExtra(u)}
                    />
                  </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {extraCountUnits.length === 0 && formMode !== 'extra' && (
            <p className="text-[11px] text-foreground-muted italic px-1">
              {t('units.noAdditional')}
            </p>
          )}

          {formMode === 'extra' && (
            <div className="bg-surface border border-border-default rounded-lg p-3 space-y-3">
              <p className="text-[10px] uppercase tracking-wide text-foreground-muted">
                {editingExtraId ? t('units.editSellingUnit') : t('units.addSellingUnit')}
              </p>
              <div>
                <label className="block text-[10px] text-foreground-muted mb-0.5">{t('units.dimension')}</label>
                <div className={lockedCls} title={t('units.sameAsDefault')}>{extraDimension}</div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-2 items-end">
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('units.unitName')}</label>
                  {isCustomExtra ? (
                    <div className="flex gap-1">
                      <input
                        value={extraUnit}
                        onChange={e => setExtraUnit(e.target.value)}
                        className={`${inputCls} flex-1`}
                        placeholder={t('units.unitNamePlaceholder')}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleExtraUnitChange('')}
                        className="px-2 text-[10px] text-foreground-muted hover:text-foreground border border-border-secondary rounded shrink-0"
                        title={t('units.pickFromList')}
                      >
                        &#x25C4;
                      </button>
                    </div>
                  ) : (
                    <AdminSelect
                      value={extraUnit}
                      onChange={handleExtraUnitChange}
                      placeholder={t('units.pick')}
                      options={extraUnitOptions}
                      sm
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">
                    {extraPredefined ? t('units.pcsPerUnitLocked') : t('units.pcsPerUnit')}
                  </label>
                  {extraPredefined ? (
                    <div className={lockedCls} title={t('units.predefinedTitle')}>
                      <span className="text-foreground font-mono">{extraFactor}</span>
                      <span className="ml-2 text-[10px] text-foreground-muted">{t('units.fixed')}</span>
                    </div>
                  ) : (
                    <input
                      type="number"
                      step="1"
                      min="2"
                      value={extraFactor}
                      onChange={e => setExtraFactor(e.target.value)}
                      className={inputCls}
                      placeholder={t('units.factorPlaceholder')}
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('units.labelUi')}</label>
                  <input
                    value={extraLabel}
                    onChange={e => setExtraLabel(e.target.value)}
                    className={inputCls}
                    placeholder={t('units.labelPlaceholder')}
                  />
                </div>
                <div className="invisible" aria-hidden />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-2 gap-y-2 items-end">
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('units.minQtyReq')}</label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={extraMinQty}
                    onChange={e => setExtraMinQty(e.target.value)}
                    className={inputCls}
                    placeholder="1"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">
                    {t('units.maxQtyLabel')}
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={extraMaxQty}
                    onChange={e => setExtraMaxQty(e.target.value)}
                    className={inputCls}
                    placeholder={t('units.maxQtyPlaceholder')}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('units.qtyStepLocked')}</label>
                  <div className={lockedCls}>
                    <span className="text-foreground font-mono">1</span>
                    <span className="ml-2 text-[10px] text-foreground-muted">{t('units.fixed')}</span>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormMode(null)
                    setEditingExtraId(null)
                  }}
                  className="px-3 h-control-sm text-xs text-foreground-muted hover:text-foreground border border-border-secondary rounded"
                >
                  {tc('actions.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveExtra}
                  disabled={saving}
                  className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-white bg-accent-500 hover:bg-accent-600 rounded disabled:opacity-50"
                >
                  {saving ? t('units.saving') : editingExtraId ? t('units.update') : t('units.addUnit')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
