import type { ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { badgeCls } from '@/components/admin/kit/tones'
import { useUnitWords } from '@/hooks/useUnitWords'
import { Dimension, DIMENSION_LABEL, UNITS } from '@/lib/catalog/units'
import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'

// ── Read-only base unit row ──

export interface BaseUnitRowProps {
  unit: ProductUnit
  /** For one piece, metre, m², litre or kg, as typed. */
  basePrice?: number | string | null
  isVariantScope: boolean
  isSubVariantScope: boolean
  inherited: boolean
  saving: boolean
  onEdit: () => void
  onReset: () => void
}

export function BaseUnitRow({
  unit,
  basePrice,
  isVariantScope,
  isSubVariantScope,
  inherited,
  saving,
  onEdit,
  onReset,
}: BaseUnitRowProps) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const each = useUnitWords().price(unit, Number(basePrice)).one
  const price = sellingUnitPrice(Number(basePrice), unit.factor)
  const valueTag = (chunks: ReactNode) => <span className="text-foreground">{chunks}</span>
  const siLabel =
    unit.dimension === 'area' ? 'm²' : unit.dimension === 'volume' ? 'L' : unit.dimension === 'weight' ? 'kg' : 'm'
  return (
    <div className="flex items-center justify-between gap-3 bg-surface-elevated border border-border-default rounded-lg px-4 py-3">
      <div className="flex min-w-0 items-center gap-2 flex-wrap">
        <span className="text-sm font-semibold text-foreground">{unit.unit}</span>
        <span className="text-border-secondary">|</span>
        <span className="text-[11px] text-foreground-muted">
          {t.rich('baseUnit.dimension', { value: DIMENSION_LABEL[unit.dimension as Dimension] ?? unit.dimension, v: valueTag })}
        </span>
        {unit.dimension === 'count' && Number(unit.factor) !== 1 && (
          <>
            <span className="text-border-secondary">·</span>
            <span className="text-[11px] text-foreground-muted">
              {t.rich('baseUnit.factor', { value: f.number(Number(unit.factor), { maximumFractionDigits: 4 }), v: valueTag })}
            </span>
          </>
        )}
        {unit.dimension !== 'count' && !unit.conversion_meta?.custom_unit && (
          <>
            <span className="text-border-secondary">·</span>
            <span className="text-[11px] text-foreground-muted">
              {t.rich('baseUnit.siFactor', { value: `${f.number(Number(unit.factor), { maximumFractionDigits: 6 })} ${siLabel}`, v: valueTag })}
            </span>
          </>
        )}
        {unit.conversion_meta?.custom_unit &&
          (() => {
            const m = unit.conversion_meta
            const dims =
              m.width && m.height
                ? `${m.length} × ${m.width} × ${m.height} ${m.dim_unit}`
                : m.width
                  ? `${m.length} × ${m.width} ${m.dim_unit}`
                  : `${m.length} ${m.dim_unit}`
            return (
              <>
                <span className="text-border-secondary">·</span>
                <span className="text-[11px] text-foreground-muted">
                  {t.rich('baseUnit.size', { value: `${dims} = ${f.number(Number(unit.factor), { maximumFractionDigits: 4 })} ${siLabel}`, v: valueTag })}
                </span>
              </>
            )
          })()}
        {unit.display_label && (
          <>
            <span className="text-border-secondary">·</span>
            <span className="text-[11px] text-foreground-muted">
              {t.rich('baseUnit.label', { value: unit.display_label, v: valueTag })}
            </span>
          </>
        )}
        <span className={`${badgeCls('green')} ms-1`}>
          {t('baseUnit.badge')}
        </span>
        {basePrice != null && basePrice !== '' && !isNaN(Number(basePrice)) && Number(basePrice) > 0 && (
          <>
            <span className="text-border-secondary">·</span>
            <span
              className="text-[11px] text-foreground-muted"
              title={
                india
                  ? t(isVariantScope ? 'baseUnit.variantPriceTitle' : 'baseUnit.productPriceTitle')
                  : t(isVariantScope ? 'baseUnit.abroad.variantPriceTitle' : 'baseUnit.abroad.productPriceTitle')
              }
            >
              {t.rich(india ? 'baseUnit.price' : 'baseUnit.abroad.price', {
                price: india ? f.number(price, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f.money(price),
                unit: unit.unit,
                v: chunks => <span className="text-foreground font-medium">{chunks}</span>,
              })}
              {each && ` · ${each}`}
            </span>
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {(isVariantScope || isSubVariantScope) && !inherited && (
          <button
            type="button"
            onClick={onReset}
            disabled={saving}
            className="text-xs text-foreground-muted hover:text-red-500 border border-border-secondary rounded px-2 h-control-sm whitespace-nowrap disabled:opacity-50"
          >
            {isSubVariantScope ? t('baseUnit.resetVariant') : t('baseUnit.resetProduct')}
          </button>
        )}
        {inherited ? (
          <button type="button" onClick={onEdit} className="text-xs text-accent-600 hover:underline">
            {t('baseUnit.override')}
          </button>
        ) : (
          <IconButton icon={Pencil} label={tc('actions.edit')} size="sm" onClick={onEdit} />
        )}
      </div>
    </div>
  )
}

export interface ProductUnit {
  id: string
  product_id: string
  variant_id: string | null
  unit: string
  factor: number | string
  dimension: Dimension
  conversion_meta: any | null
  is_base: boolean
  display_label: string | null
  notes: string | null
  min_qty: number | null
  max_qty: number | null
  qty_step: number | null
}

const DIMENSIONS: Dimension[] = ['count', 'length', 'area', 'volume', 'weight']

export interface BaseUnitFormProps {
  draftUnit: string
  setDraftUnit: (v: string) => void
  draftDimension: Dimension
  draftLabel: string
  setDraftLabel: (v: string) => void
  draftFactor: string
  setDraftFactor: (v: string) => void
  draftMinQty: string
  setDraftMinQty: (v: string) => void
  draftMaxQty: string
  setDraftMaxQty: (v: string) => void
  draftQtyStep: string
  setDraftQtyStep: (v: string) => void
  isCustomUnit: boolean
  customDimUnit: string
  setCustomDimUnit: (v: string) => void
  customLength: string
  setCustomLength: (v: string) => void
  customWidth: string
  setCustomWidth: (v: string) => void
  customHeight: string
  setCustomHeight: (v: string) => void
  dimUnits: any[]
  isPredefined: boolean
  showFactor: boolean
  customMeasureUnits: any[]
  customPreview: { factor: number; meta: object } | null
  customPreviewLabel: string
  baseUnit: ProductUnit | null
  inherited: boolean
  handleDimensionChange: (v: string) => void
  handleUnitChange: (v: string) => void
  saving: boolean
  onSave: () => void
  onCancel: () => void
  inputCls: string
  lockedCls: string
}

export default function BaseUnitForm({
  draftUnit,
  setDraftUnit,
  draftDimension,
  draftLabel,
  setDraftLabel,
  draftFactor,
  setDraftFactor,
  draftMinQty,
  setDraftMinQty,
  draftMaxQty,
  setDraftMaxQty,
  draftQtyStep,
  setDraftQtyStep,
  isCustomUnit,
  customDimUnit,
  setCustomDimUnit,
  customLength,
  setCustomLength,
  customWidth,
  setCustomWidth,
  customHeight,
  setCustomHeight,
  dimUnits,
  isPredefined,
  showFactor,
  customMeasureUnits,
  customPreview,
  customPreviewLabel,
  baseUnit,
  inherited,
  handleDimensionChange,
  handleUnitChange,
  saving,
  onSave,
  onCancel,
  inputCls,
  lockedCls,
}: BaseUnitFormProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  return (
    <div className="bg-surface border border-border-default rounded-lg p-3 space-y-3">
      <p className="text-[10px] uppercase tracking-wide text-foreground-muted">
        {baseUnit && !inherited ? t('baseUnit.editUnit') : t('baseUnit.setUnit')}
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-2 items-end">
        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.dimensionLabel')}</label>
          <AdminSelect
            value={draftDimension}
            onChange={handleDimensionChange}
            options={DIMENSIONS.map(d => ({ value: d, label: DIMENSION_LABEL[d] }))}
            sm
          />
        </div>

        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.unitName')}</label>
          {isCustomUnit ? (
            <div className="flex gap-1">
              <input
                value={draftUnit}
                onChange={e => setDraftUnit(e.target.value)}
                className={`${inputCls} flex-1`}
                placeholder={t('baseUnit.namePlaceholder')}
                autoFocus
              />
              <button
                type="button"
                onClick={() => handleUnitChange('')}
                className="px-2 text-[10px] text-foreground-muted hover:text-foreground border border-border-secondary rounded shrink-0"
                title={t('baseUnit.pickFromList')}
              >
                &#x25C4;
              </button>
            </div>
          ) : (
            <AdminSelect
              value={draftUnit}
              onChange={handleUnitChange}
              placeholder={t('baseUnit.pick')}
              options={[
                ...dimUnits.map(u => ({ value: u.key, label: u.label })),
                { value: '__custom', label: t('baseUnit.custom') },
              ]}
              sm
            />
          )}
        </div>

        {showFactor ? (
          <div>
            <label className="block text-[10px] text-foreground-muted mb-0.5">
              {isPredefined ? t('baseUnit.perPcLocked') : t('baseUnit.perPc')}
            </label>
            {isPredefined ? (
              <div className={lockedCls} title={t('baseUnit.predefined')}>
                <span className="text-foreground font-mono">{draftFactor}</span>
                <span className="ms-2 text-[10px] text-foreground-muted">{t('baseUnit.fixed')}</span>
              </div>
            ) : (
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                value={draftFactor}
                onChange={e => setDraftFactor(e.target.value)}
                className={inputCls}
                placeholder={t('baseUnit.factorPlaceholder')}
              />
            )}
          </div>
        ) : (
          <div className="invisible" aria-hidden />
        )}

        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.labelUi')}</label>
          <input
            value={draftLabel}
            onChange={e => setDraftLabel(e.target.value)}
            className={inputCls}
            placeholder={t('baseUnit.labelPlaceholder')}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-2 gap-y-2 items-end">
        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.minQty')}</label>
          <input
            type="number"
            step="any"
            min="0.000001"
            value={draftMinQty}
            onChange={e => setDraftMinQty(e.target.value)}
            className={inputCls}
            placeholder="1"
          />
        </div>
        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.maxQty')}</label>
          <input
            type="number"
            step="any"
            min="0.000001"
            value={draftMaxQty}
            onChange={e => setDraftMaxQty(e.target.value)}
            className={inputCls}
            placeholder={t('baseUnit.maxPlaceholder')}
          />
        </div>
        <div>
          <label className="block text-[10px] text-foreground-muted mb-0.5">
            {draftDimension === 'count' ? t('baseUnit.stepLocked') : t('baseUnit.step')}
          </label>
          {draftDimension === 'count' ? (
            <div className={lockedCls}>
              <span className="text-foreground font-mono">1</span>
              <span className="ms-2 text-[10px] text-foreground-muted">{t('baseUnit.fixed')}</span>
            </div>
          ) : (
            <input
              type="number"
              step="any"
              min="0.000001"
              value={draftQtyStep}
              onChange={e => setDraftQtyStep(e.target.value)}
              className={inputCls}
              placeholder={t('baseUnit.stepPlaceholder')}
            />
          )}
        </div>
      </div>

      {isCustomUnit && draftDimension !== 'count' && (
        <div className="border border-dashed border-border-secondary rounded p-2 space-y-1">
          <p className="text-[10px] text-foreground-muted uppercase tracking-wide">{t('baseUnit.measurements')}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.unit')}</label>
              <AdminSelect
                value={customDimUnit}
                onChange={v => setCustomDimUnit(v)}
                options={customMeasureUnits.map(u => ({ value: u.key, label: u.label }))}
                sm
              />
            </div>
            <div>
              <label className="block text-[10px] text-foreground-muted mb-0.5">
                {draftDimension === 'weight' ? t('baseUnit.weight') : t('baseUnit.length')}
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                value={customLength}
                onChange={e => setCustomLength(e.target.value)}
                className={inputCls}
                placeholder={t('baseUnit.lengthPlaceholder')}
              />
            </div>
            {(draftDimension === 'area' || draftDimension === 'volume') && (
              <div>
                <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.width')}</label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={customWidth}
                  onChange={e => setCustomWidth(e.target.value)}
                  className={inputCls}
                  placeholder={t('baseUnit.widthPlaceholder')}
                />
              </div>
            )}
            {draftDimension === 'volume' && (
              <div>
                <label className="block text-[10px] text-foreground-muted mb-0.5">{t('baseUnit.height')}</label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={customHeight}
                  onChange={e => setCustomHeight(e.target.value)}
                  className={inputCls}
                  placeholder={t('baseUnit.heightPlaceholder')}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {customPreview && (
        <p className="text-[11px] text-accent-600 font-medium">
          {t('baseUnit.preview', {
            unit: draftUnit || t('baseUnit.unitFallback'),
            factor: f.number(customPreview.factor, { maximumFractionDigits: 4 }),
            measure: customPreviewLabel,
          })}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 h-control-sm whitespace-nowrap text-xs text-foreground-muted hover:text-foreground border border-border-secondary rounded"
        >
          {tc('actions.cancel')}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-white bg-accent-500 hover:bg-accent-600 rounded disabled:opacity-50"
        >
          {saving ? t('baseUnit.saving') : tc('actions.save')}
        </button>
      </div>
    </div>
  )
}
