'use client'

import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMoneyText } from '@/components/admin/support/ops-api'
import type { ProductRefPayload } from '@/lib/support/types'

/** A catalog product the customer asked about. */
export default function ProductRefCard({ p }: { p: ProductRefPayload }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const matched = !!p.productId
  return (
    <div className="rounded-xl border border-border-default bg-surface-secondary p-2 flex gap-2 min-w-0">
      {p.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover bg-surface" />
      ) : (
        <span className="h-14 w-14 shrink-0 rounded-lg bg-surface" aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-foreground truncate">{p.name || p.retailerId}</p>
        {p.price != null && <p className="text-xs text-foreground-secondary tabular-nums">{money(p.price)}</p>}
        {matched ? (
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-[11px]">
            {p.url && (
              <a href={p.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-0.5 text-primary-700 dark:text-primary-300 hover:underline">
                {t('waThread.productRef.storefront')} <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <a href={`/admin/products/${p.productId}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-0.5 text-primary-700 dark:text-primary-300 hover:underline">
              {t('waThread.productRef.adminProduct')} <ExternalLink className="w-3 h-3" />
            </a>
          </p>
        ) : (
          <p className="text-[11px] text-foreground-muted">{t('waThread.productRef.notInCatalog')}</p>
        )}
      </div>
    </div>
  )
}
