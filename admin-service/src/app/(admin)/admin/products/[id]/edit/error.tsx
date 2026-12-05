'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { ErrorState, PageBody } from '@/components/admin/kit'

export default function EditProductError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  useEffect(() => {
    console.error('[product-edit] render error:', error)
  }, [error])

  return (
    <PageBody>
      <ErrorState
        title={t('products.edit.errorTitle')}
        body={
          <>
            {error.message || t('products.edit.errorBody')}
            {error.digest && <span className="mt-1 block font-mono">{t('products.edit.reference', { digest: error.digest })}</span>}
          </>
        }
        actionNode={
          <div className="flex gap-2">
            <button type="button" onClick={reset} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600">
              {tc('actions.retry')}
            </button>
            <button type="button" onClick={() => window.location.reload()} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
              {t('products.edit.reload')}
            </button>
          </div>
        }
      />
    </PageBody>
  )
}
