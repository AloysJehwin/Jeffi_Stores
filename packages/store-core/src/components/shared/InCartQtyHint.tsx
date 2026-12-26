import { useLocale, useTranslations } from 'next-intl'
import { ownWayText } from '@jeffi/i18n'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { remainingUnitQty, unitCapError, type PickerQtyCap } from '@/lib/catalog/cart-unit-cap'

function fmt(n: number) {
  return String(Number(n.toFixed(6)))
}

/** unitCapError's reason in the visitor's language: null when the quantity fits. */
export function useUnitCapMessage() {
  const t = useTranslations('ui.quantity')
  return (maxQty: number | null | undefined, inCart: number, adding: number): string | null => {
    if (unitCapError(maxQty, inCart, adding) == null) return null
    const left = remainingUnitQty(maxQty, inCart) ?? 0
    return left > 0
      ? t('canAddMore', { left: fmt(left), inCart: fmt(inCart), max: fmt(Number(maxQty)) })
      : t('maxInCartWithMax', { max: fmt(Number(maxQty)) })
  }
}

/** "5 already in cart" / "Max quantity already in cart" under an add-to-cart picker. */
export default function InCartQtyHint({
  cap,
  unitLabel,
  adding,
}: {
  cap: PickerQtyCap
  unitLabel?: string | null
  /** When set, explains why this quantity can't be added on top of the cart line. */
  adding?: number
}) {
  const t = useTranslations('ui.quantity')
  const locale = useLocale()
  const word = useUnitWord()
  const maxQty = cap.max != null ? cap.max + cap.inCart : null
  // unitCapError decides; its English reason is rebuilt here from the catalog.
  const over = adding != null && maxQty != null && !cap.full && unitCapError(maxQty, cap.inCart, adding) != null
  if (over) {
    const left = remainingUnitQty(maxQty, cap.inCart) ?? 0
    return (
      <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
        {left > 0
          ? t('canAddMore', { left: fmt(left), inCart: fmt(cap.inCart), max: fmt(maxQty) })
          : t('maxInCartWithMax', { max: fmt(maxQty) })}
      </p>
    )
  }
  if (cap.full) {
    return (
      <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
        {t('maxInCart')}
      </p>
    )
  }
  if (cap.inCart <= 0) return null
  return (
    <p role="status" className="text-xs text-foreground-muted">
      {t('inCart', { qty: unitLabel ? ownWayText(`${fmt(cap.inCart)} ${word(unitLabel)}`, locale) : fmt(cap.inCart) })}
    </p>
  )
}
