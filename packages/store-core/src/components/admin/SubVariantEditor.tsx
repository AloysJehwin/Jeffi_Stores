'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from './AdminSelect'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signLabel } from '@/components/admin/kit/format'

export interface SubVariantDraft {
  name: string
  price: string
  mrp: string
  price_ex_gst: string
  mrp_ex_gst: string
  discount_pct: string
  stock: string
  sku: string
  weight_grams: string
  length_cm: string
  breadth_cm: string
  height_cm: string
  package_type: string
  /** EAN/UPC barcode and manufacturer part number: marketplaces match listings by them. */
  gtin: string
  mpn: string
  /** Extra delivery days / charge; '' uses the variant's. */
  extra_delivery_days: string
  extra_delivery_charge: string
}

export interface InheritedShipping {
  weight_grams?: string
  package_type?: string
  length_cm?: string
  breadth_cm?: string
  height_cm?: string
  extra_delivery_days?: string
  extra_delivery_charge?: string
}

export const DIMS_REQUIRED_TYPES = ['drill_bit_tube', 'drill_bit_set_case', 'corrugated_box', 'long_tube']

export function emptySubVariantDraft(): SubVariantDraft {
  return {
    name: '',
    price: '',
    mrp: '',
    price_ex_gst: '',
    mrp_ex_gst: '',
    discount_pct: '',
    stock: '',
    sku: '',
    weight_grams: '',
    length_cm: '',
    breadth_cm: '',
    height_cm: '',
    package_type: '',
    gtin: '',
    mpn: '',
    extra_delivery_days: '',
    extra_delivery_charge: '',
  }
}

export function autoSubVariantSku(parentSku: string, name: string): string {
  return parentSku ? `${parentSku}-${name.toUpperCase().replace(/[^A-Z0-9]/g, '')}` : ''
}

function exToIncl(exVal: string, rate: number): string {
  if (!exVal) return ''
  const n = parseFloat(exVal)
  if (isNaN(n) || n < 0) return ''
  if (rate <= 0) return exVal
  return (Math.round(n * (1 + rate / 100) * 100) / 100).toFixed(2)
}

interface Props {
  mode: 'add' | 'edit'
  value: SubVariantDraft
  onChange: (next: SubVariantDraft) => void
  onSubmit: () => void
  onCancel?: () => void
  parentSku: string
  discountPct: string
  gstRate: number
  unitKey?: string | null
  packageTypes: { value: string; label: string }[]
  inherited: InheritedShipping
  disabled?: boolean
}

const inputCls =
  'field-normal w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent'
const lockedCls = `${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`
const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1'

export default function SubVariantEditor({
  mode,
  value: d,
  onChange,
  onSubmit,
  onCancel,
  parentSku,
  discountPct,
  gstRate,
  unitKey,
  packageTypes,
  inherited,
  disabled = false,
}: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const tk = useTranslations('admin.kit')
  // Outside India a sub-variant has one price and one list price (gstRate is 0 there).
  const isIndia = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  // Values are stored in English.
  const stockOptions = [
    { value: 'In Stock', label: t('subVariants.stock.inStock') },
    { value: 'Low Stock', label: t('subVariants.stock.lowStock') },
    { value: 'Out of Stock', label: t('subVariants.stock.outOfStock') },
  ]
  const set = (patch: Partial<SubVariantDraft>) => onChange({ ...d, ...patch })
  const skuIsAuto = !d.sku || d.sku === autoSubVariantSku(parentSku, d.name)
  const effectivePackage = d.package_type || inherited.package_type || 'flat_poly_auto'
  const needsDims = DIMS_REQUIRED_TYPES.includes(effectivePackage)
  const packageLabel = (v: string) => packageTypes.find(p => p.value === v)?.label || v
  const inheritedPackageLabel = inherited.package_type ? packageLabel(inherited.package_type) : ''
  const per = unitKey ? <span className="ml-1 text-[10px] font-normal text-foreground-muted">/ {unitKey}</span> : null
  const dimPlaceholder = (axis: string, inheritedValue?: string) =>
    inheritedValue ? `${axis} (${inheritedValue})` : axis

  function onNameChange(name: string) {
    set({ name, sku: skuIsAuto ? autoSubVariantSku(parentSku, name) : d.sku })
  }

  function onMrpExChange(v: string) {
    const mrpExN = parseFloat(v)
    const disc = parseFloat(discountPct || '0')
    const mrp = v ? exToIncl(v, gstRate) : ''
    if (!isNaN(mrpExN) && mrpExN > 0 && !isNaN(disc)) {
      const priceEx = String(Math.round(mrpExN * (1 - disc / 100) * 100) / 100)
      set({ mrp_ex_gst: v, mrp, price_ex_gst: priceEx, price: exToIncl(priceEx, gstRate) })
    } else {
      set({ mrp_ex_gst: v, mrp, price_ex_gst: '', price: '' })
    }
  }

  const canSubmit = !disabled && d.name.trim().length > 0

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 items-end gap-3">
        <div>
          <label className={labelCls}>{t('subVariants.nameRequired')}</label>
          <input
            type="text"
            placeholder={t('subVariants.nameExample')}
            value={d.name}
            onChange={e => onNameChange(e.target.value)}
            className={inputCls}
            disabled={disabled}
          />
        </div>
        <div>
          <label className={labelCls}>{isIndia ? t('subVariants.mrpExGst') : tk('abroad.listPriceRequired')}{per}</label>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder={t('subVariants.fromCatalog')}
            value={d.mrp_ex_gst}
            onChange={e => onMrpExChange(e.target.value)}
            className={inputCls}
            disabled={disabled}
          />
        </div>
        <div>
          <label className={labelCls}>{t('subVariants.discount')}</label>
          <input
            type="number"
            readOnly
            value={discountPct || '0'}
            className={lockedCls}
            title={t('subVariants.productDiscount')}
          />
        </div>
        {isIndia && (
          <div>
            <label className={labelCls}>{t('subVariants.mrpInclGst')}{per}</label>
            <input type="number" readOnly value={d.mrp} className={lockedCls} placeholder={t('subVariants.autoCalculated')} />
          </div>
        )}
        <div>
          <label className={labelCls}>{isIndia ? t('subVariants.priceInclGst') : tk('abroad.price')}{per}</label>
          <input type="number" readOnly value={d.price} className={lockedCls} placeholder={t('subVariants.autoCalculated')} />
        </div>
        {isIndia && (
          <div>
            <label className={labelCls}>{t('subVariants.priceExGst')}{per}</label>
            <input type="number" readOnly value={d.price_ex_gst} className={lockedCls} placeholder={t('subVariants.autoCalculated')} />
          </div>
        )}
        <div>
          <label className={labelCls}>{t('subVariants.stockStatus')}</label>
          <AdminSelect
            md
            value={d.stock || 'In Stock'}
            onChange={v => set({ stock: v })}
            options={stockOptions}
            disabled={disabled}
          />
        </div>
        <div>
          <label className={labelCls}>{skuIsAuto ? t('subVariants.skuAuto') : t('subVariants.skuManual')}</label>
          <input
            type="text"
            placeholder={t('subVariants.autoPlaceholder')}
            value={d.sku}
            onChange={e => set({ sku: e.target.value })}
            className={inputCls}
            disabled={disabled}
          />
        </div>
        <div>
          <label className={labelCls}>{t('subVariants.gtin')}</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder={t('subVariants.gtinPlaceholder')}
            value={d.gtin}
            onChange={e => set({ gtin: e.target.value.replace(/[^\d]/g, '') })}
            maxLength={14}
            className={inputCls}
            disabled={disabled}
          />
        </div>
        <div>
          <label className={labelCls}>{t('subVariants.mpn')}</label>
          <input type="text" value={d.mpn} onChange={e => set({ mpn: e.target.value })} maxLength={100} className={inputCls} disabled={disabled} />
        </div>
      </div>

      <div className="border-t border-border-default pt-3">
        <div className="flex items-baseline justify-between gap-2 flex-wrap mb-2">
          <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">{t('subVariants.shipping')}</p>
          <p className="text-[11px] text-foreground-muted">
            {t('subVariants.blankHint')}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>{t('subVariants.shipWeight')}</label>
            <input
              type="number"
              step="1"
              min="0"
              value={d.weight_grams}
              onChange={e => set({ weight_grams: e.target.value })}
              placeholder={
                inherited.weight_grams
                  ? t('subVariants.inheritWeight', { weight: inherited.weight_grams })
                  : t('subVariants.required')
              }
              className={inputCls}
              disabled={disabled}
            />
          </div>
          <div>
            <label className={labelCls}>{t('subVariants.packageType')}</label>
            <AdminSelect
              md
              value={d.package_type}
              onChange={v => set({ package_type: v })}
              options={[
                {
                  value: '',
                  label: inheritedPackageLabel
                    ? t('subVariants.inheritPackage', { type: inheritedPackageLabel })
                    : t('subVariants.inherit'),
                },
                ...packageTypes,
              ]}
              disabled={disabled}
            />
          </div>
        </div>
        {needsDims && (
          <div className="mt-3">
            <label className={labelCls}>{t('subVariants.dimensions')}</label>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.1"
                min="0"
                value={d.length_cm}
                onChange={e => set({ length_cm: e.target.value })}
                className={inputCls}
                placeholder={dimPlaceholder('L', inherited.length_cm)}
                disabled={disabled}
              />
              <input
                type="number"
                step="0.1"
                min="0"
                value={d.breadth_cm}
                onChange={e => set({ breadth_cm: e.target.value })}
                className={inputCls}
                placeholder={dimPlaceholder('B', inherited.breadth_cm)}
                disabled={disabled}
              />
              <input
                type="number"
                step="0.1"
                min="0"
                value={d.height_cm}
                onChange={e => set({ height_cm: e.target.value })}
                className={inputCls}
                placeholder={dimPlaceholder('H', inherited.height_cm)}
                disabled={disabled}
              />
            </div>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>{t('subVariants.extraDeliveryDays')}</label>
            <input
              type="number"
              step="1"
              min="0"
              max="365"
              value={d.extra_delivery_days}
              onChange={e => set({ extra_delivery_days: e.target.value })}
              placeholder={inherited.extra_delivery_days ? t('subVariants.inheritValue', { value: inherited.extra_delivery_days }) : t('subVariants.none')}
              className={inputCls}
              disabled={disabled}
            />
          </div>
          <div>
            <label className={labelCls}>{signLabel(t('subVariants.extraDeliveryCharge'), currency)}</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={d.extra_delivery_charge}
              onChange={e => set({ extra_delivery_charge: e.target.value })}
              placeholder={inherited.extra_delivery_charge ? t('subVariants.inheritValue', { value: inherited.extra_delivery_charge }) : t('subVariants.none')}
              className={inputCls}
              disabled={disabled}
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        {mode === 'edit' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-foreground-secondary hover:text-foreground border border-border-default rounded-lg hover:bg-surface transition-colors"
          >
            {tc('actions.cancel')}
          </button>
        )}
        <button
          type="button"
          onClick={onSubmit}
          disabled={!canSubmit}
          className="px-3 h-control-sm whitespace-nowrap text-xs font-semibold text-white bg-accent-500 hover:bg-accent-600 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {mode === 'add' ? t('subVariants.add') : t('subVariants.saveChanges')}
        </button>
      </div>
    </div>
  )
}
