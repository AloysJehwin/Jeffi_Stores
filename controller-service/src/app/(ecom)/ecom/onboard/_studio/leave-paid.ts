'use client'

import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'

/** Asks before an application goes on without the site design its owner paid for; `message`: the server's own words. */
export function useLeavePaid(): (message?: string) => Promise<boolean> {
  const t = useTranslations('controller.ecom')
  const confirm = useConfirm()
  return message => confirm({ title: t('studio.site.leavePaidTitle'), message: message || t('studio.site.leavePaidMessage'), confirmLabel: t('studio.site.leavePaid') })
}
