'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { Check, Trash2, X } from 'lucide-react'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import AdminSelect from '@/components/admin/AdminSelect'
import CopySku from '@/components/ui/CopySku'
import { ADMIN_INPUT_CLASS } from '@/lib/shared/format'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { fieldInputCls, useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ShelfPlacement, shelfUnit, useShelfAmounts } from '@/components/admin/ShelfQuantity'
import type { ProductUnitRow } from '@/lib/catalog/option-units'

export interface Warehouse {
  id: string
  name: string
  code: string
  address: string | null
  is_active: boolean
  code_locked?: boolean
}

export interface ShelfLocation {
  id: string
  warehouse_id: string
  warehouse_name: string
  warehouse_code: string
  aisle_code: string
  rack_code: string
  shelf_code: string
  bin_code: string | null
  display_code: string
  notes: string | null
  is_active: boolean
  is_open_shelf: boolean
  stock_count: number
}

export interface ShelfStock {
  id: string
  location_id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  quantity: number
  updated_at: string
  product_name: string
  variant_name: string | null
  sku: string
  unit_label?: string | null
  unit_name?: string | null
  unit_factor?: number | null
  unit_dimension?: string | null
  unit_meta?: Record<string, any> | null
  /** The line's stock and what all its shelves hold. */
  stock?: number | string | null
  shelved?: number | string | null
  perishable?: boolean
  serialized?: boolean
  batch_missing?: boolean
  batches?: {
    id: string
    lot_number: string | null
    manufacture_date: string | null
    expiry_date: string | null
    quantity_remaining: number
    serials?: string[]
  }[]
}

const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1'
const inputCls = ADMIN_INPUT_CLASS
const btnPrimary =
  'flex-1 control-md border border-transparent bg-accent-500 hover:bg-accent-600 text-white font-medium transition-colors disabled:opacity-50'
const btnSecondary =
  'control-md border border-border-default bg-surface hover:bg-surface-secondary text-foreground font-medium transition-colors'

export function WarehouseForm({
  onSave,
  onCancel,
  initial,
}: {
  onSave: (data: { name: string; code: string; address: string }) => Promise<void>
  onCancel: () => void
  initial?: Partial<Warehouse>
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [name, setName] = useState(initial?.name || '')
  const [code, setCode] = useState(initial?.code || '')
  const [address, setAddress] = useState(initial?.address || '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const toast = useActionToast()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !code.trim()) {
      setErr(t('shelvingParts.warehouseForm.required'))
      return
    }
    setSaving(true)
    setErr('')
    try {
      await onSave({ name: name.trim(), code: code.trim(), address: address.trim() })
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {err && (
        <div className="rounded-lg bg-red-500/5 border border-red-500/40 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          {err}
        </div>
      )}
      <div>
        <label className={labelCls}>{t('shelvingParts.warehouseForm.name')}</label>
        <input value={name} onChange={e => setName(e.target.value)} className={inputCls} placeholder={t('shelvingParts.warehouseForm.namePlaceholder')} />
      </div>
      <div>
        <label className={labelCls}>{t('shelvingParts.warehouseForm.code')}</label>
        <input
          value={code}
          onChange={e => setCode(e.target.value.toUpperCase())}
          className={inputCls + ' font-mono'}
          placeholder="WH1" // i18n-ignore
          maxLength={10}
          disabled={!!initial?.code_locked}
        />
        {initial?.code_locked && <p className="mt-1 text-xs text-foreground-muted">{t('shelvingParts.warehouseForm.codeLocked')}</p>}
      </div>
      <div>
        <label className={labelCls}>{t('shelvingParts.warehouseForm.address')}</label>
        <textarea value={address} onChange={e => setAddress(e.target.value)} className={inputCls} rows={2} />
      </div>
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? t('shelvingParts.saving') : tc('actions.save')}
        </button>
        <button type="button" onClick={onCancel} className={btnSecondary}>
          {tc('actions.cancel')}
        </button>
      </div>
    </form>
  )
}

export function LocationForm({
  warehouseId,
  onSave,
  onCancel,
  initial,
  lockedLevels = [],
}: {
  warehouseId: string
  onSave: (data: {
    aisle_code: string
    rack_code: string
    shelf_code: string
    bin_code: string
    notes: string
  }) => Promise<void>
  onCancel: () => void
  initial?: Partial<ShelfLocation>
  lockedLevels?: ('aisle' | 'rack' | 'shelf')[]
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [aisle, setAisle] = useState(initial?.aisle_code || '')
  const [rack, setRack] = useState(initial?.rack_code || '')
  const [shelf, setShelf] = useState(initial?.shelf_code || '')
  const [bin, setBin] = useState(initial?.bin_code || '')
  const [notes, setNotes] = useState(initial?.notes || '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const toast = useActionToast()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!aisle.trim() || !rack.trim() || !shelf.trim()) {
      setErr(t('shelvingParts.locationForm.required'))
      return
    }
    setSaving(true)
    setErr('')
    try {
      await onSave({
        aisle_code: aisle.trim(),
        rack_code: rack.trim(),
        shelf_code: shelf.trim(),
        bin_code: bin.trim(),
        notes: notes.trim(),
      })
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  const levels = [
    {
      key: 'aisle' as const,
      label: t('shelvingParts.locationForm.aisle'),
      placeholder: 'A',
      value: aisle,
      onChange: (v: string) => setAisle(v.toUpperCase()),
      required: true,
    },
    {
      key: 'rack' as const,
      label: t('shelvingParts.locationForm.rack'),
      placeholder: '01',
      value: rack,
      onChange: (v: string) => setRack(v),
      required: true,
    },
    {
      key: 'shelf' as const,
      label: t('shelvingParts.locationForm.shelf'),
      placeholder: 'C',
      value: shelf,
      onChange: (v: string) => setShelf(v.toUpperCase()),
      required: true,
    },
    {
      key: 'bin' as const,
      label: t('shelvingParts.locationForm.bin'),
      placeholder: '02',
      value: bin,
      onChange: (v: string) => setBin(v),
      required: false,
    },
  ]

  return (
    <form onSubmit={submit} className="space-y-3">
      {err && (
        <div className="rounded-lg bg-red-500/5 border border-red-500/40 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          {err}
        </div>
      )}
      {/* Level-by-level inputs in a breadcrumb row */}
      <div className="flex items-end gap-1.5 flex-wrap">
        {levels.map((lvl, i) => {
          const locked = lockedLevels.includes(lvl.key as any)
          return (
            <React.Fragment key={lvl.key}>
              {i > 0 && <span className="text-foreground-muted text-sm pb-1.5">–</span>}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-foreground-muted uppercase tracking-wide">
                  {lvl.label}
                  {!lvl.required && <span className="normal-case font-normal ms-0.5">{t('shelvingParts.locationForm.optional')}</span>}
                </span>
                {locked ? (
                  <div className="w-16 h-control flex items-center justify-center px-2 rounded-lg border border-border-default bg-surface-secondary text-sm font-mono select-none text-foreground-muted">
                    {lvl.value || '–'}
                  </div>
                ) : (
                  <input
                    value={lvl.value}
                    onChange={e => lvl.onChange(e.target.value)}
                    className={`${fieldInputCls} !w-16 px-2 font-mono text-center`}
                    placeholder={lvl.placeholder}
                    maxLength={10}
                  />
                )}
              </div>
            </React.Fragment>
          )
        })}
      </div>
      <div>
        <label className={labelCls}>{t('shelvingParts.locationForm.notes')}</label>
        <input
          value={notes}
          onChange={e => setNotes(e.target.value)}
          className={inputCls}
          placeholder={t('shelvingParts.locationForm.notesPlaceholder')}
        />
      </div>
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? t('shelvingParts.saving') : tc('actions.save')}
        </button>
        <button type="button" onClick={onCancel} className={btnSecondary}>
          {tc('actions.cancel')}
        </button>
      </div>
    </form>
  )
}

export function StockRow({
  row,
  locationId,
  siblingLocations,
  warehouses = [],
  warehouseId = '',
  onRefresh,
}: {
  row: ShelfStock
  locationId: string
  siblingLocations: ShelfLocation[]
  /** All warehouses, so stock can move to a location in another one. */
  warehouses?: Warehouse[]
  /** The warehouse this row's location belongs to. */
  warehouseId?: string
  onRefresh: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const canWrite = useCanWrite('shelving')
  const confirm = useConfirm()
  // Shown and typed as on the product page: pieces with their packs beside, or the measure itself.
  const amounts = useShelfAmounts()
  const unit = shelfUnit(row)
  const held = Number(row.quantity) || 0
  const empty = !(held > 0)
  // Stock of a batch product with no batch here: shown, never deleted or moved until its batch is entered.
  const batchMissing = !!row.batch_missing
  const unitWord = amounts.unitOf(unit)
  const unitStep = amounts.step(unit)
  const plainNumber = (q: number) => String(Math.round(q * 1000) / 1000)

  const [editing, setEditing] = useState(false)
  const [newQty, setNewQty] = useState(plainNumber(held))
  const [moving, setMoving] = useState(false)
  const [destId, setDestId] = useState('')
  const [destWarehouse, setDestWarehouse] = useState(warehouseId)
  // Locations of another warehouse, fetched when it is picked; null = loading.
  const [otherLocations, setOtherLocations] = useState<ShelfLocation[] | null>([])
  const [moveQty, setMoveQty] = useState(plainNumber(Math.min(Number(unit.factor) || 1, held)))
  // batch move selections: batchId → qty in base units
  const [batchMoveQtys, setBatchMoveQtys] = useState<Record<string, number>>({})
  const [batchMoveRaw, setBatchMoveRaw] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const toast = useActionToast()
  const [batchesOpen, setBatchesOpen] = useState(false)

  const batches = row.batches ?? []
  const isPerishableWithBatches = row.perishable && batches.length > 0

  function initBatchMove() {
    // pre-select all batches with their full qty
    const init: Record<string, number> = {}
    for (const b of batches) init[b.id] = b.quantity_remaining
    setBatchMoveQtys(init)
    setBatchMoveRaw({})
  }

  const totalBatchMoveQty = Object.values(batchMoveQtys).reduce((s, q) => s + q, 0)

  function expiryColor(expiry: string | null): string {
    if (!expiry) return 'text-foreground-muted'
    const days = Math.round((new Date(expiry).getTime() - Date.now()) / 86400000)
    if (days < 0) return 'text-red-500 font-semibold'
    if (days <= 7) return 'text-orange-500 font-semibold'
    if (days <= 30) return 'text-yellow-600 dark:text-yellow-400 font-semibold'
    return 'text-green-600 dark:text-green-400'
  }

  async function saveQty() {
    const next = amounts.parse(unit, newQty)
    if (!(next >= 0)) {
      setErr(t('shelvingParts.stock.invalidQty'))
      return
    }
    const diff = Math.round((next - held) * 1000) / 1000
    if (diff === 0) {
      setEditing(false)
      return
    }
    setSaving(true)
    setErr('')
    try {
      const res = await fetch('/api/admin/shelving/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location_id: locationId,
          product_id: row.product_id,
          variant_id: row.variant_id,
          sub_variant_id: row.sub_variant_id,
          quantity_change: diff,
          reason: 'adjustment',
        }),
      })
      if (!res.ok) throw new Error((await res.json()).error)
      setEditing(false)
      onRefresh()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  const otherWarehouses = warehouseId ? warehouses.filter(w => w.is_active && w.id !== warehouseId) : []
  const crossWarehouse = !!destWarehouse && destWarehouse !== warehouseId
  const destLocations = (crossWarehouse ? otherLocations ?? [] : siblingLocations).filter(
    l => l.id !== locationId && l.is_active !== false
  )

  async function pickWarehouse(id: string) {
    setDestWarehouse(id)
    setDestId('')
    if (!id || id === warehouseId) return
    setOtherLocations(null)
    try {
      const res = await fetch(`/api/admin/shelving/locations?warehouse_id=${encodeURIComponent(id)}`)
      if (!res.ok) throw new Error((await res.json()).error)
      setOtherLocations((await res.json()).locations || [])
    } catch (e: any) {
      setOtherLocations([])
      toast.error(e.message)
    }
  }

  async function doMove() {
    if (!destId) {
      setErr(t('shelvingParts.stock.selectDestination'))
      return
    }
    let qty: number
    if (isPerishableWithBatches) {
      qty = totalBatchMoveQty
      if (qty <= 0) {
        setErr(t('shelvingParts.stock.selectBatch'))
        return
      }
    } else {
      qty = amounts.parse(unit, moveQty)
      if (!(qty > 0) || qty > held) {
        setErr(t('shelvingParts.stock.invalidQty'))
        return
      }
    }
    setSaving(true)
    setErr('')
    try {
      const res = await fetch('/api/admin/shelving/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'move',
          from_location_id: locationId,
          to_location_id: destId,
          product_id: row.product_id,
          variant_id: row.variant_id,
          sub_variant_id: row.sub_variant_id,
          quantity: qty,
        }),
      })
      if (!res.ok) throw new Error((await res.json()).error)
      setMoving(false)
      onRefresh()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  // A row that holds nothing goes from the shelf; the product and its stock stay.
  async function removeEmpty() {
    const ok = await confirm({
      title: t('shelvingParts.placement.removeTitle'),
      message: t('shelvingParts.placement.removeMessage'),
      variant: 'danger',
      confirmLabel: tc('actions.delete'),
    })
    if (!ok) return
    setSaving(true)
    try {
      const q = new URLSearchParams({ location_id: locationId, product_id: row.product_id })
      if (row.variant_id) q.set('variant_id', row.variant_id)
      if (row.sub_variant_id) q.set('sub_variant_id', row.sub_variant_id)
      const res = await fetch(`/api/admin/shelving/stock?${q}`, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json()).error)
      onRefresh()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  const displayQty = amounts.full(unit, held)
  const tracked = !!(row.perishable || row.serialized)
  const hasPlacement = !tracked && row.stock != null && row.shelved != null

  return (
    <div className="px-4 py-3 sm:px-5">
      {/* On phones the amount ("240 pieces = 24 boxes") and Move take a line of their own under the name. */}
      <div className="flex items-start justify-between gap-3 max-md:flex-wrap">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground truncate" title={row.product_name}>{row.product_name}</p>
          {row.variant_name && <p className="text-xs text-foreground-secondary truncate mt-0.5" title={row.variant_name}>{row.variant_name}</p>}
          <p className="text-xs font-mono text-foreground-muted mt-0.5 [overflow-wrap:anywhere]">
            <span className="inline-flex items-center gap-1">
              {row.sku}
              {row.sku && <CopySku sku={row.sku} />}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 max-md:basis-full max-md:justify-between">
          {editing ? (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode={unitStep < 1 ? 'decimal' : 'numeric'}
                value={newQty}
                onChange={e => setNewQty(e.target.value)}
                min={0}
                step={unitStep}
                className={`${fieldInputCls} !w-20 px-2 text-center`}
              />
              <span className="text-xs text-foreground-muted">{unitWord}</span>
              <button
                onClick={saveQty}
                disabled={saving}
                aria-label={tc('actions.save')}
                className="w-control h-control flex items-center justify-center rounded-lg bg-green-500 hover:bg-green-600 text-white transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setEditing(false)}
                aria-label={tc('actions.cancel')}
                className="w-control h-control flex items-center justify-center rounded-lg border border-border-default hover:bg-surface-secondary text-foreground-secondary transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (row.perishable || row.serialized) && batches.length > 0 ? (
            <button
              onClick={() => setBatchesOpen(o => !o)}
              className="flex items-center gap-1 text-sm font-bold tabular-nums text-foreground hover:text-accent-500 transition-colors min-w-[2rem] text-end max-md:text-start max-md:relative max-md:hit-44"
            >
              {displayQty}
              <svg
                className={`w-3 h-3 ms-0.5 transition-transform text-foreground-muted ${batchesOpen ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          ) : batchMissing ? (
            <span className="text-end max-md:text-start">
              <span className="block text-sm font-bold tabular-nums text-foreground">{displayQty}</span>
              <span className="block text-xs font-medium text-amber-600 dark:text-amber-400">{t('shelvingParts.placement.batchMissing')}</span>
            </span>
          ) : empty ? (
            <span className="text-xs font-medium text-foreground-muted">{t('shelvingParts.placement.empty')}</span>
          ) : (
            <button
              onClick={() => {
                setNewQty(plainNumber(held))
                setEditing(true)
              }}
              disabled={!canWrite}
              className="text-sm font-bold tabular-nums text-foreground enabled:hover:text-accent-500 transition-colors min-w-[2rem] text-end disabled:cursor-default max-md:text-start max-md:relative max-md:hit-44"
            >
              {displayQty}
            </button>
          )}
          {canWrite && empty && (
            <button
              onClick={removeEmpty}
              disabled={saving}
              aria-label={t('shelvingParts.placement.remove')}
              title={t('shelvingParts.placement.remove')}
              className="w-control h-control flex items-center justify-center rounded-lg border border-border-default text-foreground-secondary hover:text-red-600 hover:bg-red-500/5 transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {canWrite && !empty && !batchMissing && (
            <button
              onClick={() => {
                if (isPerishableWithBatches) initBatchMove()
                setMoving(!moving)
              }}
              className="px-2.5 h-control-sm rounded-lg text-xs font-medium border border-border-default bg-surface hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
            >
              {t('shelvingParts.stock.move')}
            </button>
          )}
        </div>
      </div>
      {editing && amounts.hint(unit, Number(newQty)) && (
        <p className="mt-1 text-xs text-foreground-muted text-end max-md:text-start">{amounts.hint(unit, Number(newQty))}</p>
      )}
      {hasPlacement && <ShelfPlacement unit={unit} stock={Number(row.stock)} shelved={Number(row.shelved)} />}

      {(row.perishable || row.serialized) && batchesOpen && batches.length > 0 && (
        <div className="mt-2 rounded-lg border border-border-default overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface border-b border-border-default">
              <tr>
                <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.lot')}</th>
                <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.mfg')}</th>
                <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.expiry')}</th>
                <th className="px-3 py-1.5 text-end font-medium text-foreground-muted">{t('shelvingParts.stock.qty')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {batches.map((b, idx) => {
                const serials: string[] = Array.isArray(b.serials) ? b.serials : []
                return (
                  <React.Fragment key={b.id}>
                    <tr className="hover:bg-surface-secondary/50 transition-colors">
                      <td className="px-3 py-2 font-mono text-foreground">
                        {b.lot_number || <span className="text-foreground-muted">—</span>}
                        {idx === 0 && (
                          <span className="ms-1.5 text-[10px] bg-accent-500/10 text-accent-500 px-1 py-0.5 rounded font-medium" /* i18n-ignore */>
                            FIFO
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-foreground-muted">
                        {b.manufacture_date ? (
                          f.date(b.manufacture_date, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td className={`px-3 py-2 ${expiryColor(b.expiry_date)}`}>
                        {b.expiry_date ? (
                          f.date(b.expiry_date, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        ) : (
                          <span className="text-foreground-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-end font-medium text-foreground tabular-nums">
                        {amounts.short(unit, b.quantity_remaining)}
                      </td>
                    </tr>
                    {row.serialized && serials.length > 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 pb-2 pt-0">
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {serials.map(sn => (
                              <span
                                key={sn}
                                className="inline-flex items-center px-2 py-0.5 rounded bg-accent-500/5 text-xs font-mono text-accent-500 border border-accent-500/30"
                              >
                                {sn}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {err && (
        <div className="mt-2 rounded-lg bg-red-500/5 border border-red-500/40 px-3 py-1.5 text-xs text-red-600 dark:text-red-400">
          {err}
        </div>
      )}
      {moving && (
        <div className="mt-3 pt-3 border-t border-border-default space-y-3">
          {/* Destination picker: a warehouse (this one by default), then one of its locations */}
          <div className={`grid gap-3 ${otherWarehouses.length > 0 ? 'sm:grid-cols-2' : ''}`}>
            {otherWarehouses.length > 0 && (
              <div>
                <label className={labelCls}>{t('shelvingParts.stock.toWarehouse')}</label>
                <AdminSelect
                  options={[
                    ...warehouses.filter(w => w.id === warehouseId),
                    ...otherWarehouses,
                  ].map(w => ({
                    value: w.id,
                    label: w.id === warehouseId ? t('shelvingParts.stock.thisWarehouse', { name: w.name }) : `${w.name} (${w.code})`,
                  }))}
                  value={destWarehouse}
                  onChange={v => void pickWarehouse(v)}
                  sm
                />
              </div>
            )}
            <div>
              <label className={labelCls}>{t('shelvingParts.stock.toLocation')}</label>
              <AdminSelect
                options={[
                  {
                    value: '',
                    label:
                      crossWarehouse && otherLocations === null
                        ? t('shelvingParts.stock.loadingLocations')
                        : destLocations.length === 0
                          ? t('shelvingParts.stock.noLocations')
                          : t('shelvingParts.stock.select'),
                  },
                  ...destLocations.map(l => ({ value: l.id, label: l.display_code })),
                ]}
                value={destId}
                onChange={v => setDestId(v)}
                placeholder={t('shelvingParts.stock.select')}
                disabled={crossWarehouse && otherLocations === null}
                sm
              />
            </div>
          </div>
          {warehouses.length > 0 && otherWarehouses.length === 0 && (
            <p className="text-xs text-foreground-muted">{t('shelvingParts.stock.oneWarehouse')}</p>
          )}

          {isPerishableWithBatches ? (
            /* Batch picker for perishable products */
            <div className="rounded-lg border border-border-default overflow-x-auto">
              <table className="table-stack w-full text-xs">
                <thead className="bg-surface border-b border-border-default">
                  <tr>
                    <th className="px-3 py-1.5 w-7"></th>
                    <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.lot')}</th>
                    <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.expiry')}</th>
                    <th className="px-3 py-1.5 text-end font-medium text-foreground-muted">{t('shelvingParts.stock.avail')}</th>
                    <th className="px-3 py-1.5 text-start font-medium text-foreground-muted">{t('shelvingParts.stock.moveQty')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {batches.map((b, idx) => {
                    const checked = (batchMoveQtys[b.id] ?? 0) > 0
                    const bQty = batchMoveQtys[b.id] ?? 0
                    return (
                      <tr
                        key={b.id}
                        className={`transition-colors ${checked ? 'bg-accent-500/5' : 'hover:bg-surface-secondary/50 cursor-pointer'}`}
                        onClick={() => {
                          if (checked) {
                            setBatchMoveQtys(s => {
                              const n = { ...s }
                              delete n[b.id]
                              return n
                            })
                            setBatchMoveRaw(s => {
                              const n = { ...s }
                              delete n[b.id]
                              return n
                            })
                          } else setBatchMoveQtys(s => ({ ...s, [b.id]: b.quantity_remaining }))
                        }}
                      >
                        <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              if (checked) {
                                setBatchMoveQtys(s => {
                                  const n = { ...s }
                                  delete n[b.id]
                                  return n
                                })
                                setBatchMoveRaw(s => {
                                  const n = { ...s }
                                  delete n[b.id]
                                  return n
                                })
                              } else setBatchMoveQtys(s => ({ ...s, [b.id]: b.quantity_remaining }))
                            }}
                            className="accent-accent-500"
                          />
                        </td>
                        <td data-label={t('shelvingParts.stock.lot')} className="px-3 py-2 font-mono text-foreground">
                          {b.lot_number || <span className="text-foreground-muted">—</span>}
                          {idx === 0 && (
                            <span className="ms-1.5 text-[10px] bg-accent-500/10 text-accent-500 px-1 py-0.5 rounded font-medium" /* i18n-ignore */>
                              FIFO
                            </span>
                          )}
                        </td>
                        <td data-label={t('shelvingParts.stock.expiry')} className={`px-3 py-2 ${expiryColor(b.expiry_date)}`}>
                          {b.expiry_date ? (
                            f.date(b.expiry_date, {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          ) : (
                            <span className="text-foreground-muted">—</span>
                          )}
                        </td>
                        <td data-label={t('shelvingParts.stock.avail')} className="px-3 py-2 text-end tabular-nums text-foreground">{plainNumber(b.quantity_remaining)}</td>
                        <td data-label={t('shelvingParts.stock.moveQty')} className="px-3 py-2" onClick={e => e.stopPropagation()}>
                          {checked ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setBatchMoveQtys(s => ({ ...s, [b.id]: Math.max(1, bQty - 1) }))}
                                disabled={bQty <= 1}
                                aria-label={t('lineItems.decrease')}
                                className="w-[26px] max-md:w-control h-[26px] max-md:h-control shrink-0 flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                              >
                                ‹
                              </button>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={batchMoveRaw[b.id] ?? String(bQty)}
                                onChange={e => {
                                  const raw = e.target.value.replace(/[^0-9]/g, '')
                                  setBatchMoveRaw(s => ({ ...s, [b.id]: raw }))
                                  const v = parseInt(raw)
                                  if (!isNaN(v) && v >= 1)
                                    setBatchMoveQtys(s => ({ ...s, [b.id]: Math.min(v, b.quantity_remaining) }))
                                }}
                                onBlur={() => {
                                  const clamped = Math.min(Math.max(1, batchMoveQtys[b.id] ?? 1), b.quantity_remaining)
                                  setBatchMoveQtys(s => ({ ...s, [b.id]: clamped }))
                                  setBatchMoveRaw(s => ({ ...s, [b.id]: String(clamped) }))
                                }}
                                className="field-xs w-12 text-center font-medium text-foreground tabular-nums border border-border-default bg-surface px-1 focus:outline-none focus:ring-1 focus:ring-accent-500"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setBatchMoveQtys(s => ({ ...s, [b.id]: Math.min(b.quantity_remaining, bQty + 1) }))
                                }
                                disabled={bQty >= b.quantity_remaining}
                                aria-label={t('lineItems.increase')}
                                className="w-[26px] max-md:w-control h-[26px] max-md:h-control shrink-0 flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                              >
                                ›
                              </button>
                            </div>
                          ) : (
                            <span className="text-foreground-muted">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {totalBatchMoveQty > 0 && (
                <div className="px-3 py-2 bg-surface border-t border-border-default text-xs text-foreground-muted text-end">
                  {t.rich('shelvingParts.stock.totalToMove', {
                    amount: plainNumber(totalBatchMoveQty),
                    unit: unitWord,
                    b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Plain qty input for non-perishable */
            <div>
              <label className={labelCls}>{t('shelvingParts.stock.qtyWithUnit', { unit: unitWord })}</label>
              <input
                type="number"
                inputMode={unitStep < 1 ? 'decimal' : 'numeric'}
                value={moveQty}
                onChange={e => setMoveQty(e.target.value)}
                className={`${fieldInputCls} !w-24 px-2 text-center`}
                min={unitStep}
                step={unitStep}
                max={held}
              />
              {amounts.hint(unit, Number(moveQty)) && (
                <p className="mt-1 text-xs text-foreground-muted">{amounts.hint(unit, Number(moveQty))}</p>
              )}
            </div>
          )}

          <div className="button-row flex gap-2">
            <button
              onClick={doMove}
              disabled={saving || (isPerishableWithBatches ? totalBatchMoveQty === 0 : false)}
              className="px-4 h-control-sm whitespace-nowrap rounded-lg text-xs font-medium bg-accent-500 hover:bg-accent-600 text-white transition-colors disabled:opacity-50 max-md:order-last"
            >
              {saving ? '…' : t('shelvingParts.stock.move')}
            </button>
            <button
              onClick={() => setMoving(false)}
              className="px-3 h-control-sm rounded-lg text-xs font-medium border border-border-default bg-surface hover:bg-surface-secondary text-foreground-secondary transition-colors"
            >
              {tc('actions.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function AssignStockForm({
  location,
  onSave,
  onCancel,
}: {
  location: ShelfLocation
  onSave: () => void
  onCancel: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<{
    productId: string
    variantId: string | null
    subVariantId: string | null
    label: string
    inventoryQty: number // pieces, or the measure itself
    unallocatedQty: number | null
    unit: ProductUnitRow
  } | null>(null)
  const amounts = useShelfAmounts()
  const [qty, setQty] = useState('1')
  const [saving, setSaving] = useState(false)
  const [loadingAvail, setLoadingAvail] = useState(false)
  const [err, setErr] = useState('')
  const toast = useActionToast()

  async function handleSelect(item: { id: string; label: string }) {
    const parts = item.id.split('\x1f')
    const rawId = parts[0]
    let productId = '',
      variantId: string | null = null,
      subVariantId: string | null = null
    if (rawId.startsWith('product:')) productId = rawId.slice(8)
    else if (rawId.startsWith('variant:')) {
      variantId = rawId.slice(8)
      productId = ''
    } else if (rawId.startsWith('subvariant:')) {
      subVariantId = rawId.slice(11)
      productId = ''
      variantId = parts[14] || null
    }
    const inventoryQty = Number(parts[11]) || 0
    const resolvedProductId = parts[12] || productId

    setSelected({
      productId,
      variantId,
      subVariantId,
      label: item.label,
      inventoryQty,
      unallocatedQty: null,
      unit: shelfUnit({}),
    })
    setQuery(item.label)
    setErr('')
    setQty('1')

    setLoadingAvail(true)
    try {
      const [shelfRes, unitRes] = await Promise.all([
        fetch(
          `/api/admin/shelving/stock?${new URLSearchParams({
            ...(productId ? { product_id: productId } : {}),
            ...(variantId ? { variant_id: variantId } : {}),
            ...(subVariantId ? { sub_variant_id: subVariantId } : {}),
          })}`,
          { credentials: 'include' }
        ),
        resolvedProductId
          ? fetch(
              `/api/admin/products/${resolvedProductId}/units?${new URLSearchParams({
                ...(variantId ? { variant_id: variantId } : {}),
                ...(subVariantId ? { sub_variant_id: subVariantId } : {}),
              })}`
            )
          : null,
      ])

      let shelfTotal = 0 // base units
      if (shelfRes.ok) {
        const data = await shelfRes.json()
        shelfTotal = (data.locations || []).reduce((s: number, l: { quantity: number | string }) => s + (Number(l.quantity) || 0), 0)
      }

      let unit = shelfUnit({})
      if (unitRes?.ok) {
        const udata = await unitRes.json()
        const units: {
          unit: string
          display_label: string | null
          factor: number
          dimension: string
          is_base: boolean
          id: string
        }[] = udata.units || []
        const sellUnitId = parts[13]
        // the set in force, default first
        const sellUnit = (sellUnitId && units.find(u => u.id === sellUnitId)) || units[0]
        if (sellUnit)
          unit = shelfUnit({
            unit_name: sellUnit.unit,
            unit_label: sellUnit.display_label || sellUnit.unit,
            unit_factor: sellUnit.factor,
            unit_dimension: sellUnit.dimension,
          })
      }

      const unallocatedBase = Math.max(0, Math.round((inventoryQty - shelfTotal) * 1000) / 1000)
      setSelected(s => (s ? { ...s, unallocatedQty: unallocatedBase, unit } : s))
      setQty('1')
    } catch {
      /* non-critical */
    } finally {
      setLoadingAvail(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!selected) {
      setErr(t('shelvingParts.assign.selectProduct'))
      return
    }
    // Typed as stock is kept: pieces, or the measure itself.
    const qtyInBaseUnits = amounts.parse(selected.unit, qty)
    if (!(qtyInBaseUnits > 0)) {
      setErr(t('shelvingParts.stock.invalidQty'))
      return
    }
    if (selected.unallocatedQty !== null && qtyInBaseUnits > selected.unallocatedQty) {
      setErr(t('shelvingParts.placement.onlyFree', { amount: amounts.short(selected.unit, selected.unallocatedQty) }))
      return
    }
    setSaving(true)
    setErr('')
    try {
      const res = await fetch('/api/admin/shelving/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location_id: location.id,
          product_id: selected.productId || '',
          variant_id: selected.variantId,
          sub_variant_id: selected.subVariantId,
          quantity_change: qtyInBaseUnits,
          reason: 'assign',
        }),
      })
      if (!res.ok) throw new Error((await res.json()).error)
      onSave()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  const unallocatedBase = selected?.unallocatedQty ?? null
  const inventoryBase = selected?.inventoryQty ?? 0
  const allocatedBase = unallocatedBase !== null ? Math.round((inventoryBase - unallocatedBase) * 1000) / 1000 : null
  const unit = selected?.unit ?? shelfUnit({})
  const plain = (q: number | null) => (q === null ? '' : String(Math.round(q * 1000) / 1000))

  const inventoryDisplay = amounts.full(unit, inventoryBase)
  const unallocatedDisplay = plain(unallocatedBase)
  const maxQtyInSellUnits = unallocatedBase !== null ? unallocatedBase : undefined
  const unitLabel = amounts.unitOf(unit)
  const typedHint = amounts.hint(unit, Number(qty))
  const fillPct = inventoryBase > 0 && allocatedBase !== null ? Math.round((allocatedBase / inventoryBase) * 100) : 0

  return (
    <form onSubmit={submit} className="space-y-3 p-4 bg-surface-secondary rounded-xl border border-border-default">
      <p className="text-sm font-medium text-foreground">
        {t.rich('shelvingParts.assign.title', {
          code: location.display_code,
          loc: chunks => <span className="font-mono text-accent-500">{chunks}</span>,
        })}
      </p>
      {err && (
        <div className="rounded-lg bg-red-500/5 border border-red-500/40 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          {err}
        </div>
      )}
      <div>
        <label className={labelCls}>{t('shelvingParts.assign.productSku')}</label>
        <AdminTypeahead
          type="label_products"
          value={query}
          onChange={v => {
            setQuery(v)
            if (!v) setSelected(null)
          }}
          onSelect={handleSelect}
          placeholder={t('shelvingParts.assign.searchPlaceholder')}
        />
      </div>

      {selected && (
        <div className="rounded-lg border border-border-default bg-surface p-3 space-y-2">
          {loadingAvail ? (
            <LoadingLines lines={2} />
          ) : unallocatedBase !== null ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-foreground-muted">{t('shelvingParts.assign.totalInventory')}</span>
                <span className="font-medium text-foreground">{inventoryDisplay}</span>
              </div>
              <div className="relative h-2 rounded-full bg-surface-secondary overflow-hidden">
                <div
                  className="absolute inset-y-0 start-0 rounded-full bg-accent-500 transition-all"
                  style={{ width: `${fillPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-foreground-muted">
                  {t.rich('shelvingParts.assign.onShelves', {
                    amount: plain(allocatedBase),
                    unit: unitLabel,
                    b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                  })}
                </span>
                {unallocatedBase > 0 ? (
                  <span className="text-green-600 dark:text-green-400 font-medium">{t('shelvingParts.assign.available', { amount: String(unallocatedDisplay) })}</span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400 font-medium">{t('shelvingParts.assign.allAllocated')}</span>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {selected && (
        <div>
          <label className={labelCls}>{t('shelvingParts.assign.quantity', { unit: unitLabel })}</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode={amounts.step(unit) < 1 ? 'decimal' : 'numeric'}
              value={qty}
              onChange={e => setQty(e.target.value)}
              className={inputCls}
              min={amounts.step(unit)}
              step={amounts.step(unit)}
              max={maxQtyInSellUnits}
              disabled={loadingAvail || unallocatedBase === 0}
            />
            {unallocatedBase !== null && unallocatedBase > 0 && (
              <button
                type="button"
                onClick={() => setQty(String(unallocatedDisplay))}
                className="shrink-0 px-3 h-control-sm rounded-lg text-xs font-medium border border-border-default bg-surface hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors whitespace-nowrap"
              >
                {t('shelvingParts.assign.all', { amount: String(unallocatedDisplay) })}
              </button>
            )}
          </div>
          {typedHint && <p className="mt-1 text-xs text-foreground-muted">{typedHint}</p>}
        </div>
      )}

      <div className="button-row flex gap-2">
        <button
          type="submit"
          disabled={saving || !selected || loadingAvail || unallocatedBase === 0}
          className={`${btnPrimary} max-md:order-last`}
        >
          {saving ? t('shelvingParts.saving') : t('shelvingParts.assign.submit')}
        </button>
        <button type="button" onClick={onCancel} className={btnSecondary}>
          {tc('actions.cancel')}
        </button>
      </div>
    </form>
  )
}
