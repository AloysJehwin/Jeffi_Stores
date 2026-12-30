'use client'

import { useTranslations } from 'next-intl'
import { useUnitWords } from '@/hooks/useUnitWords'
import type { LineUnits } from '@/lib/catalog/option-units'

interface Props {
  /** Undefined until it has loaded. */
  line: LineUnits | undefined
  /** What one piece, metre, m², litre or kg of it costs. */
  price?: unknown
  /** Goes to where its units are set. None for a variant that isn't saved yet. */
  onEdit?: () => void
  /** On a phone's card that part opens in place. */
  open?: boolean
}

/** On a variant's card in the form: its own units by name, or that it sells in the ones above it, and the way to change that. */
export default function VariantUnitsLine({ line, price, onEdit, open }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const words = useUnitWords()
  if (!line) return null
  const own = line.from === 'own'
  const unit = line.units[0]
  const cost = unit && Number(unit.factor) !== 1 && Number(price) > 0 ? words.price(unit, Number(price)) : null
  const says = own ? line.units.map(words.name) : [t(line.from === 'variant' ? 'productForm.variantDetail.sellsInVariant' : 'productForm.variantDetail.sellsInProduct')]
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-secondary">
      <span className="min-w-0 [overflow-wrap:anywhere]">{[...says, cost?.unit, cost?.one].filter(Boolean).join(' · ')}</span>
      {onEdit && (
        <button type="button" onClick={onEdit} aria-expanded={open} className="relative text-accent-600 hover:underline max-md:hit-44">
          {open ? tc('actions.close') : t(own ? 'baseUnit.editUnit' : 'productForm.variantDetail.setOwnUnits')}
        </button>
      )}
    </div>
  )
}
