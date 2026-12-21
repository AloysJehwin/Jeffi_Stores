'use client'

import { useTranslations } from 'next-intl'
import { TabLinks } from '@/components/admin/kit/core'

export type ProviderTab = 'platform' | 'overrides' | 'numbers'

/** Providers' tabs: the platform default, one store's overrides, and the numbers every provider sends from. */
export default function ProviderTabs({ value }: { value: ProviderTab }) {
  const t = useTranslations('controller.console')
  const tabs = [
    { id: 'platform', label: t('searchTabs.providers.platform'), href: '/providers' },
    { id: 'overrides', label: t('searchTabs.providers.overrides'), href: '/providers?tab=overrides' },
    { id: 'numbers', label: t('nav.providersNumbers'), href: '/providers/numbers' },
  ] as const
  return <TabLinks tabs={tabs} value={value} replace={value !== 'numbers'} />
}
