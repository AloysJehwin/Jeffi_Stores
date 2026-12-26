'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal } from 'lucide-react'
import { viewFor } from '../../TasksTabs'
import { openDashboardSettings } from './open-settings'

/** Phones: the dashboard's settings as a row of the page header's "…" menu. From md up the dashboard has its own button. */
export default function DashboardSettingsAction() {
  const t = useTranslations('admin.tasks')
  const sp = useSearchParams()
  if (viewFor(new URLSearchParams(sp.toString())) !== 'dashboard') return null
  return (
    <button
      type="button"
      data-fold-always=""
      onClick={openDashboardSettings}
      aria-label={t('dashboard.configure')}
      title={t('dashboard.configure')}
      className="control-md control-icon border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground md:hidden"
    >
      <SlidersHorizontal className="h-4 w-4" aria-hidden />
    </button>
  )
}
