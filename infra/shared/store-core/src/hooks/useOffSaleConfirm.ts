'use client'

import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'

/** Asked before a category or brand is switched off: how many products go with it. With none on sale nothing is asked. */
export function useOffSaleConfirm() {
  const confirm = useConfirm()
  const t = useTranslations('admin.commerce.shared.offSale')
  return async (name: string, products: number) =>
    !products || confirm({ title: t('title', { name }), message: t('message', { count: products }), confirmLabel: t('confirm') })
}
