'use client'

import { ReceiptText, Store } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'

/** The header's icon links: the store's own page and its billing. */
export default function SpendLinks({ id }: { id: string }) {
  const t = useTranslations('controller.console')
  return (
    <>
      <IconButton icon={Store} label={t('spend.object.store')} href={`/tenants/${id}`} />
      <IconButton icon={ReceiptText} label={t('spend.object.billing')} href={`/billing/${id}`} />
    </>
  )
}
