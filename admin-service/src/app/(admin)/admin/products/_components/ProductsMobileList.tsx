'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye, Star, Tag, Power, Trash2 } from 'lucide-react'
import { useAp } from '@/contexts/AdminHostContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import ProductMobileCardBody from './ProductMobileCardBody'
import ProductMobileDetailBody from './ProductMobileDetailBody'
import ProductLabelModal from './ProductLabelModal'

interface Props {
  products: any[]
  featuredCount: number
  backUrl: string
  isSuperAdmin: boolean
  canWrite: boolean
  /** Lets a product's card be held to pick it. */
  tick?: (product: any, card: React.ReactNode) => React.ReactNode
}

export default function ProductsMobileList({
  products,
  featuredCount,
  backUrl,
  isSuperAdmin,
  canWrite,
  tick = (_, card) => card,
}: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canLabels = useHasScope('labels:read')

  const [selected, setSelected] = useState<any>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [labelProduct, setLabelProduct] = useState<{ id: string; name: string; has_variants: boolean } | null>(null)
  const [overrides, setOverrides] = useState<Record<string, { is_active?: boolean; is_featured?: boolean }>>({})
  const [busy, setBusy] = useState(false)

  const merge = (product: any) => ({ ...product, ...overrides[product.id] })

  async function patchProduct(product: any, patch: Record<string, unknown>, failure: string) {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || failure, 'error')
        return
      }
      setOverrides(prev => ({ ...prev, [product.id]: { ...prev[product.id], ...patch } }))
      setSelected((cur: any) => (cur && cur.id === product.id ? { ...cur, ...patch } : cur))
      showToast(t('products.mobile.updated', { name: product.name }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(product: any) {
    const next = !(product.is_active as boolean)
    const ok = await confirm({
      title: next ? t('products.mobile.activateTitle') : t('products.mobile.deactivateTitle'),
      message: next
        ? t('products.mobile.activateConfirm', { name: product.name })
        : t('products.mobile.deactivateConfirm', { name: product.name }),
      confirmLabel: next ? t('products.mobile.activate') : t('products.mobile.deactivate'),
      variant: next ? 'default' : 'danger',
    })
    if (!ok) return
    await patchProduct(product, { is_active: next }, t('products.errors.updateStatus'))
  }

  async function toggleFeatured(product: any) {
    const next = !(product.is_featured as boolean)
    if (next && featuredCount >= 6) {
      showToast(t('products.featured.maxWarning'), 'warning')
      return
    }
    await patchProduct(product, { is_featured: next }, t('products.errors.updateFeatured'))
  }

  async function deleteProduct(product: any) {
    const ok = await confirm({
      message: t('products.table.deleteConfirm', { name: product.name }),
      variant: 'danger',
      confirmLabel: tc('actions.delete'),
    })
    if (!ok || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setSelected(null)
        showToast(t('products.mobile.deleted', { name: product.name }), 'success')
        router.refresh()
      } else {
        showToast(data.error || t('products.errors.deleteProduct'), 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  function buildActions(product: any): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('products.mobile.viewFull'),
        icon: <Eye className="w-4 h-4" />,
        href: ap(`/admin/products/${product.id}/view`),
      },
    ]
    if (canWrite) {
      actions.push({
        key: 'feature',
        label: product.is_featured ? t('products.featured.remove') : t('products.featured.mark'),
        icon: <Star className={`w-4 h-4 ${product.is_featured ? 'fill-current' : ''}`} />,
        disabled: busy,
        onSelect: () => toggleFeatured(product),
      })
      actions.push({
        key: 'active',
        label: product.is_active ? t('products.mobile.deactivate') : t('products.mobile.activate'),
        icon: <Power className="w-4 h-4" />,
        disabled: busy,
        onSelect: () => toggleActive(product),
      })
    }
    if (canLabels) {
      actions.push({
        key: 'label',
        label: t('products.mobile.printLabel'),
        icon: <Tag className="w-4 h-4" />,
        onSelect: () => setLabelProduct({ id: product.id, name: product.name, has_variants: product.has_variants }),
      })
    }
    if (isSuperAdmin && canWrite) {
      actions.push({
        key: 'delete',
        label: t('products.mobile.deleteProduct'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => deleteProduct(product),
      })
    }
    return actions
  }

  const selectedMerged = selected ? merge(selected) : null

  return (
    <div className="space-y-3">
      {products.map(raw => {
        const product = merge(raw)
        return tick(
          raw,
          <MobileListCard
            key={product.id}
            ownId={product.id}
            accent={product.is_featured}
            ariaLabel={t('products.mobile.openProduct', { name: product.name })}
            href={ap(`/admin/products/${product.id}/view`)}
            name={product.name}
            onTap={() => setSelected(product)}
          >
            <ProductMobileCardBody product={product} />
          </MobileListCard>
        )
      })}

      <MobileDetailSheet
        open={!!selectedMerged}
        onClose={() => setSelected(null)}
        title={selectedMerged?.name}
        subtitle={selectedMerged?.sku}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
          >
            {t('products.mobile.actions')}
          </button>
        }
      >
        {selectedMerged && <ProductMobileDetailBody product={selectedMerged} />}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selectedMerged}
        onClose={() => setActionsOpen(false)}
        title={selectedMerged?.name}
        actions={selectedMerged ? buildActions(selectedMerged) : []}
      />

      <ProductLabelModal product={labelProduct} onClose={() => setLabelProduct(null)} />
    </div>
  )
}
