'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import { api, btnPrimary, FormField, NumberInput, useActionToast } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import type { WarehouseRow } from '@/lib/warehouses/types'

/** A product ref (`product:<id>`, as the typeahead gives it); `ticked` = it came from the table's selection. */
export interface Picked { id: string; label: string; ticked?: boolean }

/** Pick products (the table's ticked rows arrive pre-picked) and assign them to a warehouse, inline above the table. */
export default function AssignPanel({ warehouses, initial = [], onDone }: { warehouses: WarehouseRow[]; initial?: Picked[]; onDone: () => void }) {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Picked[]>(initial)
  const [warehouseId, setWarehouseId] = useState('')
  const [primary, setPrimary] = useState(false)
  const [stock, setStock] = useState('')
  const [busy, setBusy] = useState(false)
  const canWrite = useCanWrite('warehouses:write')
  const refs = picked.map(p => p.id)

  const assign = async () => {
    setBusy(true)
    const r = await api<{ assigned: number }>('/api/admin/warehouses/products', {
      method: 'POST',
      json: { warehouseId, refs, primary, stock: stock === '' ? null : Number(stock) },
    })
    setBusy(false)
    toast.result(r, { success: t('products.assigned', { count: r.data.assigned ?? 0 }) })
    if (r.ok) onDone()
  }

  return (
    <div className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-4">
      <FormField label={t('products.pick')} hint={t('products.pickHint', { count: picked.filter(p => p.ticked).length })}>
        <AdminTypeahead
          type="label_products"
          value={q}
          onChange={setQ}
          placeholder={t('products.searchPlaceholder')}
          onSelect={item => {
            setPicked(p => (p.some(x => x.id === item.id) ? p : [...p, { id: item.id, label: item.label }]))
            setQ('')
          }}
        />
      </FormField>
      {picked.length > 0 && (
        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
          {picked.map(p => (
            <span key={p.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-500/10 py-1 pl-2.5 pr-1 text-xs text-accent-600 dark:text-accent-400">
              <span className="truncate">{p.label}</span>
              <button type="button" onClick={() => setPicked(x => x.filter(y => y.id !== p.id))} className="rounded-full p-0.5 hover:bg-accent-500/20" aria-label={t('products.removePicked', { name: p.label })}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {/* One row: each cell is label, then a control of the same height, then any hint, so labels and controls line up. */}
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
        <FormField label={t('products.warehouse')} htmlFor="assign-warehouse">
          <AdminSelect
            id="assign-warehouse"
            value={warehouseId}
            onChange={setWarehouseId}
            placeholder={t('products.choose')}
            options={warehouses.filter(w => w.is_active).map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))}
          />
        </FormField>
        <FormField label={t('products.stockHeld')} hint={t('products.stockHint')} htmlFor="assign-stock">
          <NumberInput id="assign-stock" min={0} value={stock} onChange={e => setStock(e.target.value)} />
        </FormField>
        <FormField label={t('products.col.primary')} htmlFor="assign-primary">
          <div className="flex h-control items-center rounded-lg border border-border-default bg-surface px-3" title={t('products.makePrimary')}>
            <Toggle id="assign-primary" size="sm" checked={primary} onChange={setPrimary} label={t('products.makePrimaryShort')} ariaLabel={t('products.makePrimary')} />
          </div>
        </FormField>
      </div>
      <div className="flex justify-end border-t border-border-default pt-3">
        <button type="button" className={btnPrimary} disabled={busy || !canWrite || !warehouseId || !refs.length} onClick={assign}>
          {busy ? t('products.assigning') : t('products.assign', { count: refs.length })}
        </button>
      </div>
    </div>
  )
}
