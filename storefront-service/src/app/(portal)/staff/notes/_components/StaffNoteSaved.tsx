'use client'

import { useTranslations } from 'next-intl'
import type { StaffNoteDraft } from '@storefront/app/(portal)/staff/notes/_lib/useStaffNoteDraft'

export default function StaffNoteSaved({ d, wide = false }: { d: StaffNoteDraft; wide?: boolean }) {
  const t = useTranslations('portal.staffNotes')
  const tc = useTranslations('common')
  const name = d.customer?.name ?? ''
  return (
    <div className={wide ? 'max-w-md' : ''}>
      <h1 className="text-2xl font-bold">{tc('status.saved')}</h1>
      <p className="text-sm text-foreground-secondary mt-2">
        {d.shared ? t('savedProfileShared', { name }) : t('savedProfile', { name })}
      </p>
      {d.done && d.done.warnings.length > 0 && (
        <ul className="mt-3 text-xs text-amber-700 dark:text-amber-300 list-disc ps-4 space-y-1">
          {d.done.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      <div className="mt-8 space-y-3">
        <button
          type="button"
          onClick={() => d.reset(true)}
          className="w-full py-3 max-md:min-h-control rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-semibold"
        >
          {t('addAnother', { name })}
        </button>
        <button
          type="button"
          onClick={() => d.reset(false)}
          className="w-full py-3 max-md:min-h-control rounded-xl border border-border-secondary font-semibold"
        >
          {t('newCustomer')}
        </button>
      </div>
    </div>
  )
}
