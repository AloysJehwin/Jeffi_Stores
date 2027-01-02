'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useHasScope } from '@/contexts/AdminScopesContext'
import Link from 'next/link'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import { useRouter, useSearchParams } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import { Tabs } from '@/components/admin/kit/core'
import { DetailHeader } from '@/components/admin/kit/actions'
import { Card, Field, Fields, PageBody } from '@/components/admin/kit/layout'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { ErrorState } from '@/components/admin/kit/states'
import SupplierDetailLoading from './view/loading'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { badgeCls } from '@/components/admin/kit/tones'
import { ChangeLog } from '@/components/admin/change-log'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import SupplierCatalogue from './_components/SupplierCatalogue'
import SupplierShipments from '../_components/SupplierShipments'
import Ltr from '@/components/ui/Ltr'

type Tab = 'pos' | 'expenses' | 'products' | 'changes'
const VALID_TABS: Tab[] = ['pos', 'expenses', 'products', 'changes']

const muted = 'text-foreground-secondary'

export default function SupplierDetailClient({
  id,
  draftCount = 0,
  myDraft = false,
  startDraftAction,
  draftsNotice,
}: {
  id: string
  draftCount?: number
  /** The viewer has a draft of their own: Edit reopens it. */
  myDraft?: boolean
  startDraftAction?: (formData: FormData) => void | Promise<void>
  /** The open drafts list (EntityDrafts), rendered under the header. */
  draftsNotice?: ReactNode
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const formatMoney = (n: number) => fmt.money(n, { fractionDigits: 0 })
  // India keeps its whole rupees; abroad a document's amount keeps its cents.
  const exact = (n: number) => (india ? formatMoney(n) : fmt.money(n))
  const formatDate = (v: string) => (v ? fmt.date(v) || '—' : '—')
  const money = (v: unknown) => <span className="font-semibold text-foreground">{exact(parseFloat(String(v || '0')))}</span>
  const dateCell = (v: unknown) => <span className={`${muted} whitespace-nowrap`}>{formatDate(v as string)}</span>
  const docStatus: StatusMap = {
    paid: { label: t('suppliers.detail.docStatus.paid'), tone: 'green' },
    partial: { label: t('suppliers.detail.docStatus.partial'), tone: 'amber' },
    unpaid: { label: t('suppliers.detail.docStatus.unpaid'), tone: 'red' },
    pending: { label: t('suppliers.detail.docStatus.pending'), tone: 'amber' },
    ordered: { label: t('suppliers.detail.docStatus.ordered'), tone: 'blue' },
    draft: { label: t('suppliers.detail.docStatus.draft'), tone: 'muted' },
    sent: { label: t('suppliers.detail.docStatus.sent'), tone: 'blue' },
    received: { label: t('suppliers.detail.docStatus.received'), tone: 'green' },
    cancelled: { label: t('suppliers.detail.docStatus.cancelled'), tone: 'red' },
  }
  const canFinancial = useHasScope('financial:read')
  const canInventoryWrite = useHasScope('inventory:write')
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as Tab | null
  const initialTab: Tab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'pos'

  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTabState] = useState<Tab>(initialTab)

  function setTab(next: Tab) {
    setTabState(next)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', next)
    router.replace(ap(`/admin/suppliers/${id}/view?${params.toString()}`), { scroll: false })
  }

  useEffect(() => {
    fetch(`/api/admin/suppliers/${id}`)
      .then(r => r.json())
      .then(j => {
        setData(j)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [id])
  const reload = () =>
    fetch(`/api/admin/suppliers/${id}`)
      .then(r => r.json())
      .then(j => j?.supplier && setData(j))
      .catch(() => {})
  useLiveRefresh(reload)

  const listHref = ap('/admin/suppliers?tab=suppliers&active=true')

  if (!loading && !data?.supplier) {
    return (
      <PageBody>
        <ErrorState
          title={t('suppliers.detail.notFound')}
          body={data?.error ? <span className="break-all font-mono">{data.error}</span> : undefined}
          actionNode={
            <Link href={listHref} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {t('suppliers.detail.backToList')}
            </Link>
          }
        />
      </PageBody>
    )
  }

  if (loading || !data?.supplier) {
    return <SupplierDetailLoading />
  }

  const s = data.supplier
  const pos: any[] = data.pos || []
  const expenses: any[] = data.expenses || []
  const linkedProducts: any[] = data.linkedProducts || []
  const purchasedProducts: any[] = data.purchasedProducts || []

  const poCols: DataCol<any>[] = [
    {
      key: 'po',
      label: t('suppliers.detail.cols.po'),
      sort: r => String(r.po_number ?? ''),
      render: r => (
        <Link href={ap(`/admin/purchase-orders?tab=orders&po=${r.po_number}`)} className="font-mono font-medium text-accent-500 hover:underline">
          {r.po_number}
        </Link>
      ),
    },
    { key: 'date', label: t('suppliers.detail.cols.date'), sortType: 'date', sort: r => String(r.order_date ?? ''), render: r => dateCell(r.order_date) },
    { key: 'expected', label: t('suppliers.detail.cols.expected'), hideBelow: 'sm', sortType: 'date', sort: r => String(r.expected_date ?? ''), render: r => dateCell(r.expected_date) },
    { key: 'status', label: t('suppliers.detail.cols.status'), sort: r => String(r.status ?? ''), render: r => <StatusBadge status={r.status} map={docStatus} /> },
    { key: 'amount', label: t('suppliers.detail.cols.amount'), num: true, sort: r => parseFloat(r.total_amount || '0'), render: r => money(r.total_amount) },
  ]

  const expenseCols: DataCol<any>[] = [
    {
      key: 'bill',
      label: t('suppliers.detail.cols.bill'),
      sort: r => String(r.expense_number ?? ''),
      render: r =>
        canFinancial ? (
          <Link href={ap(`/admin/financial/payables/${r.id}/view`)} className="font-mono font-medium text-accent-500 hover:underline">
            {r.expense_number}
          </Link>
        ) : (
          <span className="font-mono font-medium text-foreground"><Ltr>{r.expense_number}</Ltr></span>
        ),
    },
    { key: 'po', label: t('suppliers.detail.cols.po'), hideBelow: 'md', sort: r => String(r.po_number ?? ''), render: r => <span className="font-mono text-xs text-foreground-secondary">{r.po_number || '—'}</span> },
    { key: 'date', label: t('suppliers.detail.cols.date'), sortType: 'date', sort: r => String(r.expense_date ?? ''), render: r => dateCell(r.expense_date) },
    {
      key: 'due',
      label: t('suppliers.detail.cols.due'),
      sortType: 'date',
      sort: r => String(r.due_date ?? ''),
      render: r => (
        <span className={`whitespace-nowrap ${new Date(r.due_date) < new Date() && r.status !== 'paid' ? 'text-red-500 font-medium' : muted}`}>
          {formatDate(r.due_date)}
        </span>
      ),
    },
    { key: 'status', label: t('suppliers.detail.cols.status'), sort: r => String(r.status ?? ''), render: r => <StatusBadge status={r.status} map={docStatus} /> },
    { key: 'amount', label: t('suppliers.detail.cols.amount'), num: true, sort: r => parseFloat(r.total_amount || '0'), render: r => money(r.total_amount) },
  ]

  const productLink = (r: any) => (
    <ProductLink productId={r.product_id} className="font-medium text-accent-500 hover:underline">
      {r.product_name}
    </ProductLink>
  )
  const variantSort = (r: any) => String(r.sub_variant_name || r.variant_name || '')
  const variantCell = (r: any) => <span className={muted}>{r.sub_variant_name || r.variant_name || '—'}</span>
  const purchasedCols: DataCol<any>[] = [
    { key: 'product', label: t('suppliers.detail.cols.product'), sort: r => String(r.product_name ?? ''), render: productLink },
    { key: 'variant', label: t('suppliers.detail.cols.variant'), sort: variantSort, render: variantCell },
    { key: 'qty', label: t('suppliers.detail.cols.totalQty'), num: true, sort: r => Number(r.total_qty || 0), render: r => <span className="text-foreground">{Number(r.total_qty || 0)}</span> },
    { key: 'last_cost', label: t('suppliers.detail.cols.lastUnitCost'), num: true, sort: r => parseFloat(r.last_unit_cost || '0'), render: r => money(r.last_unit_cost) },
    { key: 'last_order', label: t('suppliers.detail.cols.lastOrdered'), hideBelow: 'md', sortType: 'date', sort: r => String(r.last_order_date ?? ''), render: r => dateCell(r.last_order_date) },
    { key: 'pos', label: t('suppliers.detail.cols.pos'), num: true, sort: r => Number(r.po_count ?? 0), render: r => <span className={muted}>{r.po_count ?? 0}</span> },
  ]

  const link = (href: string, text: string) => (
    <a href={href} className="text-accent-500 hover:underline">
      <Ltr>{text}</Ltr>
    </a>
  )
  const bold = (v: ReactNodeLike) => <span className="font-semibold tabular-nums">{v}</span>

  return (
    <PageBody>
      <DetailHeader
        back={{ href: listHref, label: t('suppliers.page.title') }}
        title={s.name}
        status={
          <>
            {!s.is_active && <span className={badgeCls('muted')}>{tc('status.inactive')}</span>}
            {draftCount > 0 && <span className={badgeCls('amber')}>{draftCount === 1 ? t('suppliers.draftPending') : t('suppliers.detail.draftCount', { count: draftCount })}</span>}
          </>
        }
        identifiers={s.gstin ? [{ label: india ? 'GSTIN' : t('suppliers.form.taxId'), value: s.gstin, copy: true }] : undefined}
        secondary={[
          { key: 'all', label: t('suppliers.detail.allSuppliers'), href: listHref },
          ...(canInventoryWrite && s.is_active ? [{ key: 'po', label: t('purchaseOrders.newOrder'), href: ap(`/admin/purchase-orders/new?supplier=${id}`) }] : []),
        ]}
        actions={
          <>
            <ShareMenu record={{ kind: 'supplier', id: s.id }} title={s.name} />
            {s.phone && <TextOnWhatsAppButton kind="supplier" id={s.id} />}
            {canInventoryWrite && startDraftAction ? (
              <form action={startDraftAction}>
                <button
                  type="submit"
                  className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600"
                >
                  {myDraft ? t('suppliers.detail.editMyDraft') : tc('actions.edit')}
                </button>
              </form>
            ) : null}
          </>
        }
      />

      {canInventoryWrite && draftsNotice}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
        <Card title={t('suppliers.detail.contact')}>
          <Fields cols={1}>
            <Field label={t('suppliers.detail.contact')} value={s.contact_name} />
            <Field label={t('suppliers.detail.phone')} value={s.phone ? (india ? link(`tel:+91${s.phone}`, `+91 ${s.phone}`) : link(`tel:${s.phone}`, s.phone)) : null} />
            <Field label={t('suppliers.detail.email')} value={s.email ? link(`mailto:${s.email}`, s.email) : null} />
            <Field label={t('suppliers.detail.address')} value={s.address} />
          </Fields>
        </Card>

        {/* Abroad: a tax ID and a BIC, no UPI. */}
        <Card title={india ? t('suppliers.detail.gstPayment') : t('suppliers.detail.taxPayment')}>
          <Fields cols={1}>
            <Field label={india ? 'GSTIN' : t('suppliers.form.taxId')} value={s.gstin} mono />
            <Field label={t('suppliers.detail.paymentTerms')} value={s.payment_terms ? t('suppliers.detail.days', { days: s.payment_terms }) : null} />
            <Field label={t('suppliers.detail.bank')} value={s.bank_name} />
            <Field label={t('suppliers.detail.account')} value={s.account_number} mono />
            <Field label={india ? 'IFSC' : t('suppliers.form.bic')} value={s.ifsc} mono />
            {india && <Field label="UPI" value={s.upi_id} mono />}
          </Fields>
        </Card>

        <Card title={t('suppliers.detail.summary')}>
          <Fields cols={2}>
            <Field label={t('suppliers.detail.totalPos')} value={bold(s.po_count)} />
            <Field label={t('suppliers.detail.poValue')} value={bold(formatMoney(parseFloat(s.po_total || '0')))} />
            <Field label={t('suppliers.detail.totalBills')} value={bold(s.expense_count)} />
            <Field label={t('suppliers.detail.billsValue')} value={bold(formatMoney(parseFloat(s.expense_total || '0')))} />
          </Fields>
        </Card>
      </div>

      <SupplierShipments supplierId={id} />

      <div className="space-y-4">
        <Tabs
          tabs={[
            { id: 'pos' as Tab, label: t('suppliers.detail.tabs.posCount', { count: pos.length }) },
            { id: 'expenses' as Tab, label: t('suppliers.detail.tabs.billsCount', { count: expenses.length }) },
            { id: 'products' as Tab, label: t('suppliers.detail.tabs.productsCount', { count: linkedProducts.length }) },
            { id: 'changes' as Tab, label: t('suppliers.detail.tabs.changes') },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'pos' && (
          <Card flush>
            <DataTable autoCards sortNs="pos" paged rows={pos} cols={poCols} rowKey={r => String(r.id)} empty={t('suppliers.detail.emptyPos')} bare />
          </Card>
        )}

        {tab === 'expenses' && (
          <Card flush>
            <DataTable autoCards sortNs="bills" paged rows={expenses} cols={expenseCols} rowKey={r => String(r.id)} empty={t('suppliers.detail.emptyBills')} bare />
          </Card>
        )}

        {tab === 'products' && (
          <div className="space-y-4">
            <SupplierCatalogue supplierId={id} rows={linkedProducts} canWrite={canInventoryWrite} onChanged={reload} />
            <Card title={t('suppliers.detail.purchased')} flush>
              <DataTable
                autoCards
                sortNs="bought"
                paged
                rows={purchasedProducts}
                cols={purchasedCols}
                rowKey={r => `${r.product_id}-${r.variant_id || ''}-${purchasedProducts.indexOf(r)}`}
                empty={t('suppliers.detail.emptyPurchased')}
                bare
              />
            </Card>
          </div>
        )}

        {tab === 'changes' && (
          <Card flush>
            <div className="p-4 sm:p-5">
              <ChangeLog kind="supplier" id={id} variant="plain" />
            </div>
          </Card>
        )}
      </div>

      {s.notes && (
        <Card title={t('suppliers.detail.notes')}>
          <p className="text-sm text-foreground whitespace-pre-wrap">{s.notes}</p>
        </Card>
      )}
    </PageBody>
  )
}

type ReactNodeLike = string | number | null | undefined
