'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { MinusCircle, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { FilterField } from '@jeffi/list-filters/client'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, Badge, DataTable, TabAction, useActionToast, type BulkAction, type DataCol } from '@/components/admin/kit'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListFilters } from '@/components/admin/kit/list-filters'
import Toggle from '@/components/ui/Toggle'
import { PRODUCT_SEARCH } from '@/lib/filters/fields/products'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AssignmentRow } from '@/lib/warehouses/assignments'
import type { WarehouseRow } from '@/lib/warehouses/types'
import AssignPanel, { type Picked } from './AssignPanel'
import { btnSm } from './ui'

const PAGE = 25

// The page's own params; everything else in the URL is a product filter.
const OWN = new Set(['view', 'from', 'to'])

const rowKey = (r: AssignmentRow) => r.id ?? `p:${r.product_id}`

/** Which warehouse holds which products: the products list's filters, bulk assign, unassign and inline stock. */
export default function ProductsClient({ fields = [] }: { fields?: FilterField[] }) {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const sp = useSearchParams()
  const filterQs = useMemo(() => {
    const out = new URLSearchParams()
    sp?.forEach((v, k) => !OWN.has(k) && out.append(k, v))
    return out.toString()
  }, [sp])
  const [warehouseId, setWarehouseId] = useState('')
  const [unassigned, setUnassigned] = useState(false)
  // Products the panel opens with; `seed` remounts it when the ticked rows change.
  const [panel, setPanel] = useState<{ seed: number; picked: Picked[] } | null>(null)

  useEffect(() => {
    api<{ warehouses: WarehouseRow[] }>('/api/admin/warehouses').then(r => r.ok && setWarehouses(r.data.warehouses))
  }, [])

  const query = useMemo(() => {
    const qs = new URLSearchParams(filterQs)
    if (warehouseId) qs.set('warehouseId', warehouseId)
    if (unassigned) qs.set('unassigned', '1')
    return qs.toString()
  }, [filterQs, warehouseId, unassigned])

  const list = useInfiniteList<AssignmentRow>({
    key: query,
    pageSize: PAGE,
    getKey: rowKey,
    fetchPage: async (page, signal) => {
      const qs = new URLSearchParams(query)
      qs.set('page', String(page))
      qs.set('pageSize', String(PAGE))
      const data = await fetchJson<{ rows: AssignmentRow[]; total: number }>(`/api/admin/warehouses/products?${qs}`, signal)
      return { rows: data.rows ?? [], total: data.total ?? 0 }
    },
  })

  const saveStock = async (r: AssignmentRow, v: string) => {
    if (!r.id) return
    const next = v === '' ? null : Number(v)
    if (next === r.stock_quantity || (next != null && (!Number.isInteger(next) || next < 0))) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { stock_quantity: next } })
    toast.result(res, { success: t('products.stockSaved') })
    if (res.ok) list.setRows(x => x.map(y => (y.id === r.id ? { ...y, stock_quantity: next } : y)))
  }
  const setPrimary = async (r: AssignmentRow) => {
    if (!r.id) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { is_primary: !r.is_primary } })
    toast.result(res, { success: t('products.primarySaved') })
    if (res.ok) list.reload()
  }

  const openPanel = (rows: AssignmentRow[] = []) => {
    const seen = new Set<string>()
    const picked = rows.flatMap(r => {
      if (seen.has(r.product_id)) return []
      seen.add(r.product_id)
      return [{ id: `product:${r.product_id}`, label: r.product_name, ticked: true }]
    })
    setPanel(p => ({ seed: (p?.seed ?? 0) + 1, picked }))
  }

  const bulkActions: BulkAction<AssignmentRow>[] = [
    { key: 'assign', label: t('products.assignProducts'), icon: <Plus className="h-4 w-4" />, scope: 'warehouses:write', onRun: rows => openPanel(rows) },
    {
      key: 'unassign',
      label: t('products.unassignAction'),
      icon: <MinusCircle className="h-4 w-4" />,
      danger: true,
      scope: 'warehouses:write',
      onRun: async rows => {
        const ids = rows.map(r => r.id).filter((x): x is string => !!x)
        if (!ids.length) return
        const res = await api('/api/admin/warehouses/products', { method: 'DELETE', json: { ids } })
        toast.result(res, { success: t('products.unassigned', { count: ids.length }) })
        if (res.ok) list.reload()
      },
    },
  ]

  const cols: DataCol<AssignmentRow>[] = [
    {
      key: 'product',
      label: t('products.col.product'),
      className: 'max-w-[22rem]',
      render: r => (
        <div className="min-w-0" title={r.product_name}>
          <div className="truncate font-medium text-foreground">{r.product_name}</div>
          <div className="truncate text-xs text-foreground-muted">{[r.sku, r.variant_name].filter(Boolean).join(' / ')}</div>
        </div>
      ),
    },
    {
      key: 'warehouse',
      label: t('products.col.warehouse'),
      render: r => (r.warehouse_code ? <Badge tone="blue">{r.warehouse_code}</Badge> : <Badge tone="amber">{t('products.none')}</Badge>),
    },
    {
      key: 'primary',
      label: t('products.col.primary'),
      render: r =>
        r.id && (canWrite ? (
          <button type="button" className={btnSm} onClick={() => setPrimary(r)} aria-pressed={r.is_primary}>{r.is_primary ? t('products.primary') : t('products.makePrimaryShort')}</button>
        ) : r.is_primary ? <Badge tone="green">{t('products.primary')}</Badge> : null),
    },
    {
      key: 'stock',
      label: t('products.col.stock'),
      render: r =>
        r.id && (canWrite ? (
          <input
            type="number"
            min={0}
            defaultValue={r.stock_quantity ?? ''}
            aria-label={t('products.stockFor', { name: r.product_name })}
            onBlur={e => saveStock(r, e.target.value)}
            className="h-control w-24 rounded-lg border border-border-default bg-surface px-2 text-sm tabular-nums"
          />
        ) : (r.stock_quantity ?? '-')),
    },
  ]

  return (
    <div className="space-y-4">
      {canWrite && <TabAction onClick={() => (panel ? setPanel(null) : openPanel())} icon={<Plus className="h-4 w-4" />} label={t('products.assignProducts')} />}
      <div className="flex flex-wrap items-center gap-2">
        <AdminSelect
          ariaLabel={t('products.filterWarehouse')}
          value={warehouseId}
          onChange={setWarehouseId}
          options={[{ value: '', label: t('products.allWarehouses') }, ...warehouses.map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))]}
          className="w-full sm:w-56"
          disabled={unassigned}
        />
        <span className="inline-flex h-control items-center rounded-lg border border-border-default bg-surface px-3">
          <Toggle size="sm" checked={unassigned} onChange={setUnassigned} label={t('products.notInAny')} />
        </span>
      </div>
      <ListFilters entity="products" cards="warehouses.products.kpis" fields={fields} search={PRODUCT_SEARCH} noun={t('tabs.products')} views={false} share={false} />
      {panel && canWrite && (
        <AssignPanel
          key={panel.seed}
          warehouses={warehouses}
          initial={panel.picked}
          onDone={() => { setPanel(null); list.reload() }}
        />
      )}
      <DataTable
        rows={list.rows}
        infinite={list}
        cols={cols}
        rowKey={rowKey}
        selectable={canWrite}
        bulkActions={canWrite ? bulkActions : undefined}
        empty={t('products.empty')}
        autoCards
      />
    </div>
  )
}
