'use client'

import { useId, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { priceAfterDiscount } from '@jeffi/api-contracts/src/list-price'
import { Fact, Facts } from '@/components/admin/kit/facts'
import { FormField, MoneyInput, NumberInput } from '@/components/admin/kit/form'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { exGstCost } from '@/lib/purchasing/prefill'

/** A supplier's price as typed, per piece. With a list price, `unit_cost` is worked out from it, without tax. */
export interface SupplierPriceInput {
  unit_cost: string
  gst_inclusive?: boolean
  list_price?: string
  discount_pct?: string
}

/** The row after an edit of its list price or discount: the buying price follows them. */
export function withListPrice<T extends SupplierPriceInput>(row: T, edit: Partial<Pick<SupplierPriceInput, 'list_price' | 'discount_pct'>>): T {
  const next = { ...row, ...edit }
  const buy = priceAfterDiscount(next.list_price, next.discount_pct)
  if (buy != null) return { ...next, unit_cost: buy.toFixed(2), gst_inclusive: false }
  // The list price is gone or can't be read: the last buying price stays, to be typed over.
  return next
}

/** List price less the supplier's discount is the buying price; below, that price with tax and what a sale earns on it. */
export default function SupplierPriceFields({ value, onChange, gstRate, sellingPrice, costHint, required }: {
  value: SupplierPriceInput
  onChange: (next: SupplierPriceInput) => void
  /** The product's GST rate; unknown leaves the line with tax out. */
  gstRate?: number | null
  /** What a piece sells for, without tax. */
  sellingPrice?: number | null
  /** What one unit of the prices is. */
  costHint?: ReactNode
  required?: boolean
}) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const id = useId()
  const listed = priceAfterDiscount(value.list_price, value.discount_pct)
  const inclusive = india && !!value.gst_inclusive && listed == null
  const cost = listed ?? (Number(value.unit_cost) || 0)
  const net = inclusive ? exGstCost(cost, true, gstRate) : cost
  const each = (n: number) => fmt.money(n, { fractionDigits: Math.abs(n * 100 - Math.round(n * 100)) > 0.001 ? 4 : 2 })
  const profit = sellingPrice && net > 0 ? sellingPrice - net : null
  const badDiscount = !!value.discount_pct && !(Number(value.discount_pct) >= 0 && Number(value.discount_pct) <= 100)

  return (
    <>
      <FormField label={india ? t('productSuppliers.listPriceExGst') : t('productSuppliers.listPrice')} htmlFor={`${id}-list`} hint={costHint}>
        <MoneyInput id={`${id}-list`} min="0" step="any" value={value.list_price ?? ''} onChange={e => onChange(withListPrice(value, { list_price: e.target.value }))} />
      </FormField>
      <FormField label={t('productSuppliers.discount')} htmlFor={`${id}-off`} error={badDiscount ? t('productSuppliers.discountRange') : undefined}>
        <NumberInput id={`${id}-off`} min="0" max="100" step="any" value={value.discount_pct ?? ''} onChange={e => onChange(withListPrice(value, { discount_pct: e.target.value }))} />
      </FormField>
      <FormField
        label={!india ? t('productSuppliers.buyPrice') : inclusive ? t('productSuppliers.buyPriceInclGst') : t('productSuppliers.buyPriceExGst')}
        htmlFor={`${id}-cost`}
        hint={listed != null ? t('productSuppliers.workedOut') : costHint}
        required={required}
      >
        <MoneyInput
          id={`${id}-cost`}
          min="0"
          value={value.unit_cost}
          readOnly={listed != null}
          onChange={e => onChange({ ...value, unit_cost: e.target.value })}
          className={listed != null ? 'bg-surface-secondary' : ''}
        />
      </FormField>
      {net > 0 && (india && gstRate != null || profit != null) && (
        <div className="col-span-full rounded-lg bg-surface-secondary px-3 py-2">
          <Facts>
            {india && gstRate != null && (inclusive
              ? <Fact label={t('productSuppliers.withoutGst')} value={each(net)} />
              : <Fact label={t('productSuppliers.withGst', { rate: fmt.number(gstRate) })} value={fmt.money(net * (1 + gstRate / 100), { fractionDigits: 2 })} />)}
            {profit != null && (
              <Fact
                label={t('productSuppliers.profitAtPrice')}
                value={<span className={profit < 0 ? 'text-red-600 dark:text-red-400' : ''}>{fmt.money(profit, { fractionDigits: 2 })} ({fmt.percent(profit / sellingPrice!, 1)})</span>}
              />
            )}
          </Facts>
        </div>
      )}
    </>
  )
}
