'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { fieldInputCls } from '@/components/admin/kit'
import { PACKAGE_TYPE_LABELS } from '@/lib/shipping/shipping'

// Inputs of the Controls operations that take more than one value.

export type BulkFields = Record<string, string>
export const PANEL_OPS = ['set_stock_sync', 'set_stock_status', 'set_package', 'set_declarations']

const LEVELS = ['products', 'variants', 'subs']
const CHOICES = [
  { value: 'keep', key: 'keep' },
  { value: 'computed', key: 'computed' },
  { value: 'In Stock', key: 'inStock' },
  { value: 'Low Stock', key: 'lowStock' },
  { value: 'Out of Stock', key: 'outOfStock' },
]
const PACKAGE_NUMBERS = ['weight_grams', 'length_cm', 'breadth_cm', 'height_cm']
const DECLARATIONS = [
  'manufacturer_name', 'manufacturer_address', 'packer_name', 'packer_address', 'importer_name', 'importer_address', 'consumer_care',
]

const isStock = (opKey: string) => opKey === 'set_stock_sync' || opKey === 'set_stock_status'
// Turning sync on computes from units unless told otherwise; every other case leaves a level alone.
const levelDefault = (opKey: string, fields: BulkFields) => (opKey === 'set_stock_sync' && fields.enabled === 'true' ? 'computed' : 'keep')
const camel = (v: string) => v.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())

/** The request value of a panel operation. */
export function bulkValue(opKey: string, fields: BulkFields): Record<string, unknown> {
  if (isStock(opKey)) {
    const levels = Object.fromEntries(LEVELS.map(l => [l, fields[l] || levelDefault(opKey, fields)]))
    return opKey === 'set_stock_sync' ? { enabled: fields.enabled === 'true', ...levels } : levels
  }
  const keys = opKey === 'set_package' ? [...PACKAGE_NUMBERS, 'package_type'] : DECLARATIONS
  return Object.fromEntries(keys.filter(k => fields[k]?.trim()).map(k => [k, fields[k].trim()]))
}

export function bulkReady(opKey: string, fields: BulkFields): boolean {
  if (opKey === 'set_stock_sync') return !!fields.enabled
  if (opKey === 'set_stock_status') return LEVELS.some(l => !!fields[l] && fields[l] !== 'keep')
  return Object.keys(bulkValue(opKey, fields)).length > 0
}

export default function BulkOpFields({
  opKey,
  fields,
  onChange,
  inheritToVariants,
  onInherit,
}: {
  opKey: string
  fields: BulkFields
  onChange: (fields: BulkFields) => void
  inheritToVariants: boolean
  onInherit: (value: boolean) => void
}) {
  const t = useTranslations('admin.core')
  const tp = useTranslations('admin.commerce')
  const set = (key: string, value: string) => onChange({ ...fields, [key]: value })
  const label = 'block text-xs font-medium text-foreground-secondary mb-1.5'
  const panel = 'bg-surface border border-border-default rounded-lg p-3 space-y-3'
  const input = (key: string, type: 'text' | 'number') => (
    <div key={key}>
      {/* i18n-keys: admin.core.controls.fields.* */}
      <label className={label} htmlFor={`bulk-${key}`}>{t(`controls.fields.${key}`)}</label>
      <input
        id={`bulk-${key}`}
        type={type}
        min={type === 'number' ? 0 : undefined}
        value={fields[key] ?? ''}
        onChange={e => set(key, e.target.value)}
        className={fieldInputCls}
      />
    </div>
  )

  if (isStock(opKey)) {
    return (
      <div className={panel}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {opKey === 'set_stock_sync' && (
            <div>
              <label className={label}>{t('controls.stock.sync')}</label>
              <AdminSelect
                ariaLabel={t('controls.stock.sync')}
                value={fields.enabled ?? ''}
                placeholder={t('controls.stock.choose')}
                options={[
                  { value: 'true', label: t('controls.stock.on') },
                  { value: 'false', label: t('controls.stock.off') },
                ]}
                // Choosing again resets the levels to that choice's defaults.
                onChange={v => onChange({ enabled: v })}
              />
            </div>
          )}
          {LEVELS.map(level => (
            <div key={level}>
              {/* i18n-keys: admin.core.controls.stock.levels.* */}
              <label className={label}>{t(`controls.stock.levels.${level}`)}</label>
              <AdminSelect
                value={fields[level] || levelDefault(opKey, fields)}
                ariaLabel={t(`controls.stock.levels.${level}`)}
                // i18n-keys: admin.core.controls.stock.choices.*
                options={CHOICES.map(c => ({ value: c.value, label: t(`controls.stock.choices.${c.key}`) }))}
                onChange={v => set(level, v)}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-foreground-muted">{t('controls.stock.hint')}</p>
      </div>
    )
  }

  if (opKey === 'set_package') {
    return (
      <div className={panel}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {PACKAGE_NUMBERS.map(key => input(key, 'number'))}
          <div>
            <label className={label}>{t('controls.fields.package_type')}</label>
            <AdminSelect
              ariaLabel={t('controls.fields.package_type')}
              value={fields.package_type ?? ''}
              placeholder={t('controls.stock.choices.keep')}
              // i18n-keys: admin.commerce.productForm.packageTypes.*
              options={Object.keys(PACKAGE_TYPE_LABELS).map(v => ({ value: v, label: tp(`productForm.packageTypes.${camel(v)}`) }))}
              onChange={v => set('package_type', v)}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={inheritToVariants}
            onChange={e => onInherit(e.target.checked)}
            className="w-4 h-4 shrink-0 accent-accent-500 rounded"
          />
          <span className="text-sm text-foreground">{t('controls.fields.inherit')}</span>
        </label>
        <p className="text-xs text-foreground-muted">{t('controls.fields.filledOnly')}</p>
      </div>
    )
  }

  return (
    <div className={panel}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{DECLARATIONS.map(key => input(key, 'text'))}</div>
      <p className="text-xs text-foreground-muted">{t('controls.fields.filledOnly')}</p>
    </div>
  )
}
