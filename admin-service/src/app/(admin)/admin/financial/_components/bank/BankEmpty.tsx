'use client'

import { useTranslations } from 'next-intl'
import { Landmark, Upload } from 'lucide-react'
import { EmptyState, FormButton } from '@/components/admin/kit'
import type { SupportedBank } from '@/lib/finance/bank-statements/types'

/** First visit: what the tab does and which banks' statements it reads. */
export function BankEmpty({ banks, onUpload }: { banks: SupportedBank[]; onUpload?: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  return (
    <div className="space-y-4">
      <EmptyState
        icon={<Landmark className="h-5 w-5" />}
        title={t('empty.title')}
        body={t('empty.body')}
        actionNode={
          onUpload ? (
            <FormButton type="button" icon={Upload} onClick={onUpload}>
              {t('actions.upload')}
            </FormButton>
          ) : undefined
        }
      />
      <div data-card="" className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('empty.banks')}</p>
        {banks.length ? (
          <ul className="flex flex-wrap gap-2 max-md:flex-col max-md:gap-0">
            {banks.map(b => (
              <li key={b.code} data-list-card="" className="rounded-md border border-border-default px-2.5 py-1 max-md:py-2 text-xs text-foreground-secondary" title={b.fileKinds.join(', ').toUpperCase()}>
                {b.name}
                <span className="ms-1.5 text-foreground-muted">{b.fileKinds.join(' · ').toUpperCase()}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground-muted">{t('empty.noBanks')}</p>
        )}
        <p className="mt-3 text-xs text-foreground-muted">{t('empty.privacy')}</p>
      </div>
    </div>
  )
}
