'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import CollapsibleSection from '@/components/admin/CollapsibleSection'
import type { AttentionItem, AttentionSeverity } from '@/lib/shared/crm-insights-shared'

const DOT: Record<AttentionSeverity, string> = {
  high: 'bg-red-500',
  medium: 'bg-amber-500',
  low: 'bg-border-default',
}

export default function AttentionQueueCard({ items }: { items: AttentionItem[] }) {
  const t = useTranslations('admin.customers')
  return (
    <CollapsibleSection title={t('crm.attention.title')} count={items.length} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('crm.attention.empty')}</p>
      ) : (
        <div className="divide-y divide-border-default">
          {items.map((it, i) => (
            <Link
              key={`${it.kind}-${i}`}
              href={ap(it.href)}
              className="flex items-center gap-3 py-2.5 group hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[it.severity]}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground truncate group-hover:text-accent-600 transition-colors" title={it.label}>
                  {it.label}
                </p>
                <p className="text-[11px] text-foreground-muted truncate mt-0.5" title={it.sub}>{it.sub}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </CollapsibleSection>
  )
}
