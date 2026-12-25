'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye, Power, Trash2, ExternalLink } from 'lucide-react'
import { useAp } from '@/contexts/AdminHostContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { badgeCls } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'

interface Props {
  brands: any[]
  backUrl: string
}

export default function BrandsMobileList({ brands, backUrl }: Props) {
  const ap = useAp()
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useHasScope('brands:write')
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')

  const [selected, setSelected] = useState<any>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [overrides, setOverrides] = useState<Record<string, { is_active?: boolean }>>({})
  const [busy, setBusy] = useState(false)

  const merge = (brand: any) => ({ ...brand, ...overrides[brand.id] })

  async function toggleActive(brand: any) {
    if (busy) return
    setBusy(true)
    const next = !(brand.is_active as boolean)
    try {
      const res = await fetch(`/api/admin/brands/${brand.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: brand.name,
          slug: brand.slug,
          description: brand.description ?? null,
          website: brand.website ?? null,
          logo_url: null,
          is_active: next,
          return_allowed: brand.return_allowed,
          return_window_days: brand.return_window_days,
          replacement_allowed: brand.replacement_allowed,
          replacement_window_days: brand.replacement_window_days,
        }),
      })
      if (!res.ok) {
        showToast(t('brands.toasts.statusFailed'), 'error')
        return
      }
      setOverrides(prev => ({ ...prev, [brand.id]: { ...prev[brand.id], is_active: next } }))
      setSelected((cur: any) => (cur && cur.id === brand.id ? { ...cur, is_active: next } : cur))
      showToast(next ? t('brands.toasts.activated', { name: brand.name }) : t('brands.toasts.deactivated', { name: brand.name }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function deleteBrand(brand: any) {
    const ok = await confirm({
      title: t('brands.actions.delete'),
      message: t('brands.actions.deleteConfirm', { name: brand.name }),
      confirmLabel: tc('actions.delete'),
      variant: 'danger',
    })
    if (!ok || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/brands/${brand.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('brands.toasts.deleteFailedRetry'), 'error')
        return
      }
      setSelected(null)
      showToast(t('brands.toasts.deleted', { name: brand.name }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  function buildActions(brand: any): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('brands.mobile.view'),
        icon: <Eye className="w-4 h-4" />,
        href: ap(`/admin/brands/${brand.id}/view`),
      },
    ]
    if (canWrite) {
      actions.push({
        key: 'active',
        label: brand.is_active ? t('categories.mobile.deactivate') : t('categories.mobile.activate'),
        icon: <Power className="w-4 h-4" />,
        disabled: busy,
        onSelect: () => toggleActive(brand),
      })
      actions.push({
        key: 'delete',
        label: t('brands.mobile.delete'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => deleteBrand(brand),
      })
    }
    return actions
  }

  const selectedMerged = selected ? merge(selected) : null

  return (
    <div className="space-y-3">
      {brands.map(raw => {
        const brand = merge(raw)
        return (
          <MobileListCard key={brand.id} ariaLabel={t('categories.mobile.open', { name: brand.name })} href={ap(`/admin/brands/${brand.id}/view`)} name={brand.name} onTap={() => setSelected(brand)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground truncate" title={brand.name}>{brand.name}</div>
                <div className="text-xs text-foreground-muted truncate" title={brand.slug}><Ltr>{brand.slug}</Ltr></div>
              </div>
              <span className={`flex-shrink-0 ${badgeCls(brand.is_active ? 'green' : 'muted')}`}>
                {brand.is_active ? tc('status.active') : tc('status.inactive')}
              </span>
            </div>
            {brand.description && (
              <div className="text-xs text-foreground-muted mt-2 line-clamp-2">{brand.description}</div>
            )}
          </MobileListCard>
        )
      })}

      <MobileDetailSheet
        open={!!selectedMerged}
        onClose={() => setSelected(null)}
        title={selectedMerged?.name}
        subtitle={selectedMerged?.slug}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 rounded-lg transition-colors"
          >
            {t('categories.labels.actions')}
          </button>
        }
      >
        {selectedMerged && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span className={badgeCls(selectedMerged.is_active ? 'green' : 'muted')}>
                {selectedMerged.is_active ? tc('status.active') : tc('status.inactive')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div>
                <p className="text-xs text-foreground-muted">{t('brands.labels.slug')}</p>
                <p className="text-sm text-foreground font-medium break-all">{selectedMerged.slug || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('brands.labels.website')}</p>
                {selectedMerged.website ? (
                  <a
                    href={selectedMerged.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-accent-500 font-medium inline-flex items-center gap-1 break-all"
                  >
                    {t('brands.labels.visit')} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <p className="text-sm text-foreground font-medium">—</p>
                )}
              </div>
            </div>
            {selectedMerged.description && (
              <div className="border-t border-border-default pt-4">
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('brands.labels.description')}</p>
                <p className="text-sm text-foreground leading-relaxed">{selectedMerged.description}</p>
              </div>
            )}
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selectedMerged}
        onClose={() => setActionsOpen(false)}
        title={selectedMerged?.name}
        actions={selectedMerged ? buildActions(selectedMerged) : []}
      />
    </div>
  )
}
