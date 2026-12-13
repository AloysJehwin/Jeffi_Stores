'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { FilterField } from '@jeffi/list-filters/client'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, Badge, TabAction, useActionToast } from '@/components/admin/kit'
import { ListFilters } from '@/components/admin/kit/list-filters'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import Toggle from '@/components/ui/Toggle'
import { PRODUCT_SEARCH } from '@/lib/filters/fields/products'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AssignmentRow } from '@/lib/warehouses/assignments'
import type { WarehouseRow } from '@/lib/warehouses/types'
import AssignPanel from './AssignPanel'
import { btnDangerSm, btnSm } from './ui'

const PAGE = 25

// The page's own params; everything else in the URL is a product filter.
const OWN = new Set(['view', 'from', 'to'])

/** Which warehouse holds which products: the products list's filters, bulk assign, unassign and inline stock. */
export default function ProductsClient({ fields = [] }: { fields?: FilterField[] }) {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const [rows, setRows] = useState<AssignmentRow[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const sp = useSearchParams()
  const filterQs = useMemo(() => {
    const out = new URLSearchParams()
    sp?.forEach((v, k) => !OWN.has(k) && out.append(k, v))
    return out.toString()
  }, [sp])
  const [warehouseId, setWarehouseId] = useState('')
  const [unassigned, setUnassigned] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [panel, setPanel] = useState(false)

  useEffect(() => {
    api<{ warehouses: WarehouseRow[] }>('/api/admin/warehouses').then(r => r.ok && setWarehouses(r.data.warehouses))
  }, [])
  useEffect(() => setPage(1), [filterQs])

  const load = useCallback(async () => {
    const qs = new URLSearchParams(filterQs)
    qs.set('page', String(page))
    qs.set('pageSize', String(PAGE))
    if (warehouseId) qs.set('warehouseId', warehouseId)
    if (unassigned) qs.set('unassigned', '1')
    const r = await api<{ rows: AssignmentRow[]; total: number }>(`/api/admin/warehouses/products?${qs}`)
    if (r.ok) { setRows(r.data.rows); setTotal(r.data.total); setSelected(new Set()) }
    else toast.error(r.data.error ?? t('loadFailed'))
  }, [page, filterQs, warehouseId, unassigned, toast, t])
  useEffect(() => {
    load()
  }, [load])

  const key = (r: AssignmentRow) => r.id ?? `p:${r.product_id}`
  const toggle = (k: string) => setSelected(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const selRows = (rows ?? []).filter(r => selected.has(key(r)))

  const saveStock = async (r: AssignmentRow, v: string) => {
    if (!r.id) return
    const next = v === '' ? null : Number(v)
    if (next === r.stock_quantity || (next != null && (!Number.isInteger(next) || next < 0))) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { stock_quantity: next } })
    toast.result(res, { success: t('products.stockSaved') })
    if (res.ok) setRows(x => x && x.map(y => (y.id === r.id ? { ...y, stock_quantity: next } : y)))
  }
  const setPrimary = async (r: AssignmentRow) => {
    if (!r.id) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { is_primary: !r.is_primary } })
    toast.result(res, { success: t('products.primarySaved') })
    if (res.ok) load()
  }
  const unassign = async () => {
    const ids = selRows.map(r => r.id).filter((x): x is string => !!x)
    if (!ids.length) return
    const res = await api('/api/admin/warehouses/products', { method: 'DELETE', json: { ids } })
    toast.result(res, { success: t('products.unassigned', { count: ids.length }) })
    if (res.ok) load()
  }

  const pages = Math.max(1, Math.ceil(total / PAGE))
  return (
    <div className="space-y-4">
      {canWrite && <TabAction onClick={() => setPanel(p => !p)} icon={<Plus className="h-4 w-4" />} label={t('products.assignProducts')} />}
      <div className="flex flex-wrap items-center gap-2">
        <AdminSelect
          ariaLabel={t('products.filterWarehouse')}
          value={warehouseId}
          onChange={v => { setWarehouseId(v); setPage(1) }}
          options={[{ value: '', label: t('products.allWarehouses') }, ...warehouses.map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))]}
          className="w-full sm:w-56"
          disabled={unassigned}
        />
        <span className="inline-flex h-control items-center rounded-lg border border-border-default bg-surface px-3">
          <Toggle size="sm" checked={unassigned} onChange={v => { setUnassigned(v); setPage(1) }} label={t('products.notInAny')} />
        </span>
      </div>
      <ListFilters entity="products" fields={fields} search={PRODUCT_SEARCH} noun={t('tabs.products')} views={false} share={false} />
      {canWrite && selRows.some(r => r.id) && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-accent-500/30 bg-accent-500/5 px-4 py-2.5 text-sm">
          <span className="text-foreground">{t('products.selected', { count: selRows.filter(r => r.id).length })}</span>
          <button type="button" className={btnDangerSm} onClick={unassign}>{t('products.unassign', { count: selRows.filter(r => r.id).length })}</button>
        </div>
      )}
      {panel && canWrite && (
        <AssignPanel
          warehouses={warehouses}
          selectedProducts={selRows.filter(r => !r.id).map(r => r.product_id)}
          onDone={() => { setPanel(false); load() }}
        />
      )}
      {!rows ? (
        <LoadingTable rows={6} columns={[t('products.col.product'), t('products.col.warehouse'), t('products.col.stock')]} />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border-default bg-surface-elevated p-6 text-center text-sm text-foreground-muted">{t('products.empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default bg-surface-secondary text-left text-foreground-secondary">
                {canWrite && <th className="w-10 px-3 py-2.5" />}
                <th className="px-3 py-2.5 font-medium">{t('products.col.product')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.warehouse')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.primary')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.stock')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={key(r)} className="border-b border-border-default last:border-0">
                  {canWrite && (
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={t('products.select', { name: r.product_name })} checked={selected.has(key(r))} onChange={() => toggle(key(r))} className="h-4 w-4 cursor-pointer rounded border-border-default accent-accent-500" />
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-foreground">{r.product_name}</div>
                    <div className="text-xs text-foreground-muted">{[r.sku, r.variant_name].filter(Boolean).join(' / ')}</div>
                  </td>
                  <td className="px-3 py-2.5">{r.warehouse_code ? <Badge tone="blue">{r.warehouse_code}</Badge> : <Badge tone="amber">{t('products.none')}</Badge>}</td>
                  <td className="px-3 py-2.5">
                    {r.id && (canWrite ? (
                      <button type="button" className={btnSm} onClick={() => setPrimary(r)} aria-pressed={r.is_primary}>{r.is_primary ? t('products.primary') : t('products.makePrimaryShort')}</button>
                    ) : r.is_primary ? <Badge tone="green">{t('products.primary')}</Badge> : null)}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.id && (canWrite ? (
                      <input
                        type="number"
                        min={0}
                        defaultValue={r.stock_quantity ?? ''}
                        aria-label={t('products.stockFor', { name: r.product_name })}
                        onBlur={e => saveStock(r, e.target.value)}
                        className="h-control w-24 rounded-lg border border-border-default bg-surface px-2 text-sm tabular-nums"
                      />
                    ) : (r.stock_quantity ?? '-'))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE && (
        <div className="flex items-center justify-between text-sm text-foreground-secondary">
          <span>{t('products.page', { page, pages, total })}</span>
          <div className="flex gap-2">
            <button type="button" className={btnSm} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{t('products.prev')}</button>
            <button type="button" className={btnSm} disabled={page >= pages} onClick={() => setPage(p => p + 1)}>{t('products.next')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
