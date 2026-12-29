'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import HoverCard from '@/components/ui/HoverCard'
import { useToast } from '@/contexts/ToastContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useOffSaleConfirm } from '@/hooks/useOffSaleConfirm'
import { ap } from '@/lib/shared/admin-path'
import { DataTable, Dialog, Field, Fields, StatusBadge, ACTIVE_STATUS, badgeCls, type DataCol, type LoadPage } from '@/components/admin/kit'
import BrandsMobileList from './BrandsMobileList'
import Ltr from '@/components/ui/Ltr'

interface Brand {
  id: string
  name: string
  slug: string
  description: string | null
  website: string | null
  is_active: boolean
  return_allowed: boolean
  return_window_days: number
  replacement_allowed: boolean
  replacement_window_days: number
  /** Its products on sale. */
  on_sale?: number
}

const site = (url: string) => url.replace(/^https?:\/\//, '')

/** Active/Inactive chip; a toggle for admins with brands:write (optimistic, reverts on failure). */
function StatusCell({ brand }: { brand: Brand }) {
  const [isActive, setIsActive] = useState(brand.is_active)
  const [toggling, setToggling] = useState(false)
  const confirmOffSale = useOffSaleConfirm()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')

  async function toggleStatus(e: React.MouseEvent) {
    e.stopPropagation()
    if (toggling) return
    const next = !isActive
    if (!next && !(await confirmOffSale(brand.name, brand.on_sale ?? 0))) return
    setToggling(true)
    setIsActive(next)
    try {
      const res = await fetch(`/api/admin/brands/${brand.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      })
      if (!res.ok) setIsActive(!next)
    } catch {
      setIsActive(!next)
    } finally {
      setToggling(false)
    }
  }

  return (
    <RequireWrite scope="brands:write" fallback={<StatusBadge status={String(isActive)} map={ACTIVE_STATUS} />}>
      <button
        type="button"
        onClick={toggleStatus}
        disabled={toggling}
        title={isActive ? t('brands.table.deactivate') : t('brands.table.activate')}
        className={`${badgeCls(isActive ? 'green' : 'muted')} transition-opacity ${toggling ? 'opacity-50' : 'hover:opacity-75'}`}
      >
        {isActive ? tc('status.active') : tc('status.inactive')}
      </button>
    </RequireWrite>
  )
}

export default function BrandsTable({
  brands,
  total,
  page,
  pageSize,
  loadPage,
  isActive,
  search,
  backUrl,
}: {
  brands: Brand[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<Brand>
  isActive?: string
  search?: string
  backUrl: string
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const [open, setOpen] = useState<Brand | null>(null)
  const [editing, setEditing] = useState<Brand | null>(null)
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const viewHref = (b: Brand) => ap(`/admin/brands/${b.id}?back=${encodeURIComponent(backUrl)}`)

  // Preserve every query param (tab, filters, search) and only change ?page, so advancing a page
  // never drops ?tab=list — otherwise the parent Suspense re-keys and remounts the list.
  const sp = useSearchParams()
  const pageHref = (p: number) => {
    const params = new URLSearchParams(sp.toString())
    if (p > 1) params.set('page', String(p))
    else params.delete('page')
    const qs = params.toString()
    return ap(`/admin/brands${qs ? `?${qs}` : ''}`)
  }

  const [gone, setGone] = useState<Set<string>>(new Set())

  async function deleteBrand(brand: Brand) {
    const res = await fetch(`/api/brands/${brand.id}`, { method: 'DELETE' })
    if (!res.ok) {
      showToast((await res.json().catch(() => ({})))?.error || t('brands.toasts.deleteFailed'), 'error')
      return
    }
    showToast(t('brands.toasts.deleted', { name: brand.name }), 'success')
    setGone(g => new Set(g).add(String(brand.id)))
    router.refresh()
  }

  const cols: DataCol<Brand>[] = [
    {
      key: 'name',
      label: t('brands.labels.brand'),
      sortParam: 'name',
      render: b => (
        <div className="min-w-0">
          <HoverCard
            trigger={
              <Link href={viewHref(b)} className="font-semibold text-foreground hover:text-accent-500 transition-colors" onClick={e => e.stopPropagation()}>
                {b.name}
              </Link>
            }
            align="left"
            side="bottom"
            width="260px"
          >
            <div className="p-3 space-y-2">
              <p className="font-semibold text-foreground text-sm [overflow-wrap:anywhere]">{b.name}</p>
              <div className="text-xs text-foreground-secondary space-y-1">
                <div className="flex justify-between gap-4">
                  <span>{t('brands.labels.slug')}</span>
                  <span className="min-w-0 break-all font-mono text-foreground"><Ltr>{b.slug}</Ltr></span>
                </div>
                {b.website && (
                  <div className="flex justify-between gap-4">
                    <span>{t('brands.labels.website')}</span>
                    <a href={b.website} target="_blank" rel="noopener noreferrer" title={b.website} className="text-accent-500 hover:underline truncate max-w-[140px]">
                      {site(b.website)}
                    </a>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span>{t('brands.labels.status')}</span>
                  <StatusBadge status={String(b.is_active)} map={ACTIVE_STATUS} />
                </div>
              </div>
              {b.description && <p className="text-xs text-foreground-muted border-t border-border-default pt-2 line-clamp-3" title={b.description}>{b.description}</p>}
            </div>
          </HoverCard>
          {b.description && <div className="mt-0.5 max-w-xs truncate text-xs text-foreground-muted" title={b.description}>{b.description}</div>}
        </div>
      ),
    },
    { key: 'slug', label: t('brands.labels.slug'), sortParam: 'slug', render: b => <span className="block max-w-[200px] truncate font-mono text-xs text-foreground-secondary" title={b.slug}><Ltr>{b.slug}</Ltr></span> },
    {
      key: 'website',
      label: t('brands.labels.website'),
      sortParam: 'website',
      hideBelow: 'md',
      render: b =>
        b.website ? (
          <a href={b.website} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline" onClick={e => e.stopPropagation()}>
            {site(b.website)}
          </a>
        ) : (
          <span className="text-foreground-muted">-</span>
        ),
    },
    { key: 'status', label: t('brands.labels.status'), sortParam: 'status', render: b => <StatusCell brand={b} /> },
  ]

  return (
    <>
      <DataTable<Brand>
        mode="server"
        loadPage={loadPage}
        hide={r => gone.has(String(r.id))}
        rows={brands}
        cols={cols}
        rowKey={b => b.id}
        exportKey="brands"
        ownColumns={{ list: 'brands' }}
        cardHead={{ title: 'name', status: 'status' }}
        total={total}
        page={page}
        pageSize={pageSize}
        pageHref={pageHref}
        onRowClick={setOpen}
        mobile={rows => <BrandsMobileList brands={rows} backUrl={backUrl} />}
        empty={{ title: t('brands.table.emptyTitle'), body: t('brands.table.emptyBody') }}
        rowActions={b => [
          {
            key: 'edit',
            kind: 'edit',
            label: t('brands.actions.edit'),
            onSelect: () => setEditing(b),
            scope: 'brands:write',
          },
          {
            key: 'delete',
            kind: 'delete',
            label: t('brands.actions.delete'),
            scope: 'brands:write',
            onSelect: () => deleteBrand(b),
            confirm: {
              title: t('brands.actions.delete'),
              message: t('brands.actions.deleteConfirm', { name: b.name }),
              confirmLabel: tc('actions.delete'),
              variant: 'danger',
            },
          },
        ]}
      />

      {editing && (
        <DraftConfirmModal
          entity="brands"
          productId={editing.id}
          productName={editing.name}
          productSku={null}
          existingDraftId={null}
          backUrl={backUrl}
          onClose={() => setEditing(null)}
        />
      )}

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.name}
        description={open && <span className="font-mono"><Ltr>{open.slug}</Ltr></span>}
        zIndex="z-[300]"
        footer={
          open && (
            <Link href={viewHref(open)} onClick={() => setOpen(null)} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600">
              {t('brands.dialog.view')}
            </Link>
          )
        }
      >
        {open && (
          <div className="space-y-5 max-md:space-y-4">
            <Fields>
              <Field label={t('brands.labels.status')} value={<StatusBadge status={String(open.is_active)} map={ACTIVE_STATUS} />} />
              {open.website && (
                <Field
                  label={t('brands.labels.website')}
                  value={
                    <a href={open.website} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">
                      {site(open.website)}
                    </a>
                  }
                />
              )}
              {open.description && <Field span={2} label={t('brands.labels.description')} value={open.description} />}
            </Fields>
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('categories.policy.heading')}</h3>
              <Fields>
                <Field label={t('categories.policy.returns')} value={<span className={badgeCls(open.return_allowed ? 'green' : 'red')}>{open.return_allowed ? t('categories.policy.nDays', { days: open.return_window_days }) : t('categories.policy.notAllowed')}</span>} />
                <Field label={t('categories.policy.replacement')} value={<span className={badgeCls(open.replacement_allowed ? 'green' : 'red')}>{open.replacement_allowed ? t('categories.policy.nDays', { days: open.replacement_window_days }) : t('categories.policy.notAllowed')}</span>} />
              </Fields>
            </div>
          </div>
        )}
      </Dialog>
    </>
  )
}
