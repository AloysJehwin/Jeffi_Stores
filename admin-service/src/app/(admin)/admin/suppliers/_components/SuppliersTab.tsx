'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { canonicalQuery } from '@jeffi/list-filters/client'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters } from '@/components/admin/kit/list-filters'
import { SUPPLIER_FIELDS, SUPPLIER_SEARCH } from '@/lib/filters/fields/suppliers'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { useListSort } from '@/components/admin/kit/list-sort'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { StatusBadge, ACTIVE_STATUS } from '@/components/admin/kit/status'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import SuppliersMobileList from './SuppliersMobileList'
import { PAGE_SIZE, type Supplier } from '@/components/admin/purchasing/shared'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Ltr from '@/components/ui/Ltr'

export default function SuppliersTab() {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const canWriteSuppliers = useCanWrite('inventory')
  const india = useStoreIsIndia()
  // The list's filters from the URL; all=true so no Status choice means every supplier.
  const sp = useSearchParams()
  const query = canonicalQuery(sp, SUPPLIER_FIELDS)
  const q = new URLSearchParams(query)
  const search = q.get('search') || ''
  const active = q.get('active')
  const { sort, dir } = useListSort()

  const list = useInfiniteList<Supplier>({
    key: `${query}|${sort}|${dir}`,
    pageSize: PAGE_SIZE,
    getKey: s => s.id,
    fetchPage: async (pg, signal) => {
      const params = new URLSearchParams(query)
      params.set('all', 'true')
      params.set('page', String(pg))
      params.set('limit', String(PAGE_SIZE))
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      const json = await fetchJson(`/api/admin/inventory/suppliers?${params}`, signal)
      return { rows: json?.suppliers || [], total: json?.total || 0 }
    },
  })
  const suppliers = list.rows

  async function toggleActive(s: Supplier) {
    const res = await fetch(`/api/admin/inventory/suppliers/${s.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !s.is_active }),
    })
    if (!res.ok) return
    // A row that no longer matches the Status filter leaves the list.
    if (active === String(s.is_active)) list.setRows(rows => rows.filter(r => r.id !== s.id))
    else list.setRows(rows => rows.map(r => (r.id === s.id ? { ...r, is_active: !s.is_active } : r)))
  }

  const cols: DataCol<Supplier>[] = [
    {
      key: 'name',
      label: t('suppliers.list.name'),
      sortParam: 'name',
      render: s => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Link href={ap(`/admin/suppliers/${s.id}/view`)} className="max-w-[240px] truncate font-medium text-foreground hover:text-accent-500 hover:underline" title={s.name}>
            {s.name}
          </Link>
          <DraftLockBadge lock={s.draft_lock} mine={s.draft_lock?.mine} />
        </span>
      ),
    },
    { key: 'gstin', label: india ? 'GSTIN' : t('suppliers.form.taxId'), sortParam: 'gstin', render: s => <span className="font-mono text-xs text-foreground-secondary">{s.gstin || '—'}</span> },
    { key: 'contact', label: t('suppliers.list.contact'), hideBelow: 'sm', sortParam: 'contact', render: s => <span className="block max-w-[180px] truncate text-foreground-secondary" title={s.contact_name || undefined}>{s.contact_name || '—'}</span> },
    { key: 'phone', label: t('suppliers.list.phone'), hideBelow: 'md', sortParam: 'phone', render: s => <span className="text-foreground-secondary">{s.phone ? <Ltr>{india ? `+91 ${s.phone}` : s.phone}</Ltr> : '—'}</span> },
    { key: 'terms', label: t('suppliers.list.terms'), num: true, hideBelow: 'lg', sortParam: 'terms', render: s => <span className="text-foreground-secondary">{t('suppliers.list.days', { days: s.payment_terms })}</span> },
    { key: 'pos', label: t('suppliers.list.pos'), num: true, sortParam: 'pos', render: s => <span className="text-foreground-secondary">{s.po_count}</span> },
    {
      key: 'status',
      label: t('suppliers.list.status'),
      sortParam: 'status',
      render: s => <StatusBadge status={String(s.is_active)} map={ACTIVE_STATUS} label={s.is_active ? tc('status.active') : tc('status.inactive')} />,
    },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div data-tour="suppliers.filters">
        <ListFilters entity="suppliers" cards="suppliers.list.kpis" fields={SUPPLIER_FIELDS} search={SUPPLIER_SEARCH} noun={t('suppliers.list.noun')} tab="suppliers" exportable />
      </div>

      {/* Pages of PAGE_SIZE load on scroll; column sort is server-side (?sort&dir). */}
      <div data-tour="suppliers.table">
      <DataTable<Supplier>
        rows={suppliers}
        cols={cols}
        rowKey={s => s.id}
        exportKey="suppliers"
        ownColumns={{ list: 'suppliers' }}
        cardHead={{ title: 'name', status: 'status' }}
        infinite={list}
        empty={search ? t('suppliers.list.emptySearch', { search }) : t('suppliers.list.empty')}
        mobile={rows => <SuppliersMobileList suppliers={rows} canWrite={canWriteSuppliers} onToggleActive={toggleActive} />}
        rowActions={s => [
          { key: 'edit', kind: 'edit', label: t('suppliers.list.edit'), href: ap(`/admin/suppliers/${s.id}/edit`), scope: 'inventory' },
          {
            key: 'toggle',
            kind: 'toggle',
            label: s.is_active ? t('suppliers.list.deactivate') : t('suppliers.list.activate'),
            onSelect: () => toggleActive(s),
            scope: 'inventory',
          },
        ]}
      />
      </div>
    </div>
  )
}
