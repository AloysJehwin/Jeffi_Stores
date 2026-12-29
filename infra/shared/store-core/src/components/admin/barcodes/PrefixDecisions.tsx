'use client'

import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { FormButton } from '@/components/admin/kit'
import type { UndecidedPrefix } from '@/lib/gtin-sync/coverage'

/** Amazon lists a brand's items under a code prefix the store has not decided on: trust or reject it, once per brand. */
export default function PrefixDecisions({ prefixes, canWrite, onDecide }: { prefixes: UndecidedPrefix[]; canWrite: boolean; onDecide: (p: UndecidedPrefix, status: 'trusted' | 'rejected') => void }) {
  const t = useTranslations('admin.commerce')
  if (!prefixes.length) return null
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{t('barcodes.prefix.title')}</h3>
      {prefixes.map(p => (
        <div key={`${p.brandId}:${p.prefix}`} className="rounded-lg border border-border-default p-3">
          <p className="text-sm text-foreground">{t('barcodes.prefix.question', { n: formatNumber(p.count), brand: p.brand ?? '', prefix: p.prefix })}</p>
          <ul className="mt-1 space-y-0.5 text-xs text-foreground-muted">
            {p.samples.map((s, i) => (
              <li key={i}>
                {[s.name, s.sku, s.ean].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
          {canWrite && (
            <div className="mt-2 flex gap-2">
              <FormButton type="button" onClick={() => onDecide(p, 'trusted')}>
                {t('barcodes.prefix.trust')}
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => onDecide(p, 'rejected')}>
                {t('barcodes.prefix.reject')}
              </FormButton>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
