'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { BarChart3, Sparkles } from 'lucide-react'
import CopySku from '@/components/ui/CopySku'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ACTIVE_STATUS, DetailHeader, StatusBadge, ViewDraftLink } from '@/components/admin/kit'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import type { HeldDraft } from './product-view'
import Ltr from '@/components/ui/Ltr'

const ghost = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'

export function ProductHeader({
  p,
  heldDraft,
  canEnrich,
  onAi,
  onEdit,
}: {
  p: any
  heldDraft?: HeldDraft | null
  canEnrich: boolean
  onAi: () => void
  onEdit: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  return (
    <DetailHeader
      back={{ href: ap('/admin/products'), label: t('products.page.title') }}
      title={p.name}
      // One state under the actions; featured and the handling warnings are in the summary below.
      states={<StatusBadge status={String(!!p.is_active)} map={ACTIVE_STATUS} label={p.is_active ? tc('status.active') : tc('status.inactive')} />}
      subtitle={
        p.sku ? (
          <span className="inline-flex max-w-full items-center gap-1 font-mono text-xs">
            <span className="min-w-0 break-all"><Ltr>{p.sku}</Ltr></span>
            <CopySku sku={p.sku} />
          </span>
        ) : undefined
      }
      actions={
        <>
          <ShareMenu record={{ kind: 'product', id: p.id }} title={p.name} />
          {canEnrich && (
            <button type="button" onClick={onAi} className={`${ghost} ${phoneIcon}`}>
              <Sparkles className="h-4 w-4 text-accent-500" />
              {/* i18n-ignore */}
              AI
            </button>
          )}
          <Link href={ap(`/admin/products/${p.id}/analytics`)} className={`${ghost} ${phoneIcon}`}>
            <BarChart3 aria-hidden className="h-4 w-4 md:hidden" />
            {t('products.view.analytics')}
          </Link>
          {heldDraft ? (
            <ViewDraftLink held={heldDraft} />
          ) : (
            <RequireWrite scope="products:write">
              <button type="button" onClick={onEdit} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600">
                {tc('actions.edit')}
              </button>
            </RequireWrite>
          )}
        </>
      }
    />
  )
}
