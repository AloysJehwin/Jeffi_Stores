'use client'

import { useTranslations } from 'next-intl'
import Toggle from '@/components/ui/Toggle'

interface Props {
  checked: boolean
  onChange: (made: boolean) => void
  /** Already marked on the level above, which settles it here. */
  from?: 'product' | 'variant' | null
}

/** Marks a product, an option or a sub-option as made by the store: no supplier, and nothing paid for it. */
export default function MadeByUsSwitch({ checked, onChange, from }: Props) {
  const t = useTranslations('admin.commerce')
  return (
    <div className="space-y-1">
      <Toggle checked={checked || !!from} disabled={!!from} onChange={onChange} label={t('productSuppliers.madeByUs')} />
      <p className="text-xs text-foreground-muted">
        {from ? t(from === 'product' ? 'productSuppliers.madeByUsProduct' : 'productSuppliers.madeByUsVariant') : t('productSuppliers.madeByUsHelp')}
      </p>
    </div>
  )
}
