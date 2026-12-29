'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Power, Trash2, ChevronRight } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useAp } from '@/contexts/AdminHostContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { DetailLines, type CardDetail } from '@/components/admin/kit/card-details'
import CategoryMobileCardBody from './CategoryMobileCardBody'
import CategoryMobileDetailBody from './CategoryMobileDetailBody'

interface Category {
  id: string
  name: string
  slug: string
  description: string | null
  icon_name: string | null
  display_order: number
  is_active: boolean
  parent_category_id: string | null
  sku_prefix?: string | null
  return_allowed?: boolean | null
  return_window_days?: number | null
  replacement_allowed?: boolean | null
  replacement_window_days?: number | null
}

interface Props {
  typeFilter: string
  pagedMain: Category[]
  pagedSubOnly: Category[]
  getSubcats: (parentId: string) => Category[]
  query: string
  collapsed: Set<string>
  onToggleCollapse: (id: string) => void
  categoriesById: Map<string, Category>
  productCounts: Record<string, number>
  backUrl: string
  onToggleStatus: (category: Category) => void
  onDeleted: (id: string) => void
  /** The columns the person shows (all, until they choose): a card leaves out the hidden ones. */
  shown?: ReadonlySet<string>
  /** The chosen columns a card doesn't show by itself, as lines under it. */
  lacking?: CardDetail<Category>[]
}

export default function CategoriesMobileList({
  typeFilter,
  pagedMain,
  pagedSubOnly,
  getSubcats,
  query,
  collapsed,
  onToggleCollapse,
  categoriesById,
  productCounts,
  backUrl,
  onToggleStatus,
  onDeleted,
  shown,
  lacking = [],
}: Props) {
  const ap = useAp()
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useHasScope('categories:write')
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')

  const [selected, setSelected] = useState<Category | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function deleteCategory(category: Category) {
    const ok = await confirm({
      title: t('categories.row.deleteCategory'),
      message: t('categories.row.deleteConfirm', { name: category.name }),
      confirmLabel: tc('actions.delete'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok || deleting) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/categories/${category.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('categories.toasts.deleteFailed'), 'error')
        return
      }
      setSelected(null)
      showToast(t('categories.toasts.deleted', { name: category.name }), 'success')
      onDeleted(category.id)
      router.refresh()
    } finally {
      setDeleting(false)
    }
  }

  function buildActions(category: Category): MobileAction[] {
    const current = categoriesById.get(category.id) ?? category
    const actions: MobileAction[] = []
    if (canWrite) {
      actions.push({
        key: 'active',
        label: current.is_active ? t('categories.mobile.deactivate') : t('categories.mobile.activate'),
        icon: <Power className="w-4 h-4" />,
        onSelect: () => onToggleStatus(current),
      })
      actions.push({
        key: 'delete',
        label: t('categories.mobile.delete'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: deleting,
        onSelect: () => deleteCategory(current),
      })
    }
    return actions
  }

  function renderCard(category: Category, isSubcat: boolean, subCount?: number) {
    const current = categoriesById.get(category.id) ?? category
    return (
      <MobileListCard
        ariaLabel={t('categories.mobile.open', { name: current.name })}
        href={ap(`/admin/categories/${current.id}/view`)}
        name={current.name}
        onTap={() => setSelected(current)}
      >
        <CategoryMobileCardBody category={current} isSubcat={isSubcat} subCount={subCount} shown={shown} />
        <DetailLines r={current} details={lacking} />
      </MobileListCard>
    )
  }

  const selectedParentName = selected?.parent_category_id
    ? categoriesById.get(selected.parent_category_id)?.name ?? null
    : null
  const selectedSubCount = selected && !selected.parent_category_id ? getSubcats(selected.id).length : undefined

  return (
    <>
      <div className="space-y-3">
        {typeFilter === 'sub'
          ? pagedSubOnly.map(sub => <Fragment key={sub.id}>{renderCard(sub, true)}</Fragment>)
          : pagedMain.map(cat => {
              const subcats = getSubcats(cat.id)
              const visibleSubcats = query
                ? subcats.filter(
                    s => s.name.toLowerCase().includes(query) || s.slug.toLowerCase().includes(query)
                  )
                : subcats
              const isCollapsed = collapsed.has(cat.id)
              return (
                <div key={cat.id} className="space-y-2">
                  <div className="relative">
                    {renderCard(cat, false, subcats.length)}
                    {subcats.length > 0 && (
                      <button
                        type="button"
                        aria-label={isCollapsed ? t('categories.mobile.expand') : t('categories.mobile.collapse')}
                        onClick={() => onToggleCollapse(cat.id)}
                        className="hit-44 absolute start-1 top-1 z-10 p-1 text-foreground-muted"
                      >
                        <ChevronRight className={`w-4 h-4 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
                      </button>
                    )}
                  </div>
                  {!isCollapsed &&
                    visibleSubcats.map(sub => (
                      <div key={sub.id} className="ms-6">
                        {renderCard(sub, true)}
                      </div>
                    ))}
                </div>
              )
            })}
      </div>

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle={selected?.slug}
        footer={
          canWrite ? (
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
            >
              {t('categories.labels.actions')}
            </button>
          ) : undefined
        }
      >
        {selected && (
          <CategoryMobileDetailBody
            category={selected}
            parentName={selectedParentName}
            subCount={selectedSubCount}
            productCount={productCounts[selected.id]}
          />
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.name}
        actions={selected ? buildActions(selected) : []}
      />
    </>
  )
}
