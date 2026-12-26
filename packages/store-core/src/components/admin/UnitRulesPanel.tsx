'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signOf } from '@/components/admin/kit/format'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import IconButton from '@/components/ui/IconButton'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'

export interface ProductUnitRule {
  id: string
  product_unit_id: string
  rule_type: string
  config: any
  is_active: boolean
  priority: number
}

interface Props {
  productId: string
  unitId: string
  unitVariantId: string | null
  rules: ProductUnitRule[]
  unitLabel: string
  onChanged: () => void | Promise<void>
}

const inputCls =
  'px-2 py-1.5 border border-border-secondary rounded bg-surface text-foreground text-sm focus:ring-1 focus:ring-accent-500 w-full h-control-sm'

// Rules live on the unit row. Product-level units (variant_id IS NULL) use the
// product rules endpoint; variant-level units use the variant rules endpoint.
// When a variant inherits from product, the returned unit rows are product-level,
// so we route via unit.variant_id, not the page's variantId prop.
function rulesUrl(productId: string, unitId: string, unitVariantId: string | null) {
  return unitVariantId
    ? `/api/admin/products/${productId}/variants/${unitVariantId}/units/${unitId}/rules`
    : `/api/admin/products/${productId}/units/${unitId}/rules`
}

interface Tier {
  min_qty: number
  price: number
}

export default function UnitRulesPanel({ productId, unitId, unitVariantId, rules, unitLabel, onChanged }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const sign = signOf(useStoreConfig().region?.currency)
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('inventory')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [minQty, setMinQty] = useState('')
  const [price, setPrice] = useState('')

  const tieredRules = rules.filter(r => r.rule_type === 'tiered_price')

  async function addTier() {
    const minQtyNum = parseFloat(minQty)
    const priceNum = parseFloat(price)
    if (!Number.isFinite(minQtyNum) || minQtyNum <= 0) {
      showToast(t('unitRules.minQtyPositive'), 'error')
      return
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      showToast(t('unitRules.pricePositive'), 'error')
      return
    }

    setBusy(true)
    try {
      const res = await fetch(rulesUrl(productId, unitId, unitVariantId), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rule_type: 'tiered_price',
          config: { tiers: [{ min_qty: minQtyNum, price: priceNum }] },
          is_active: true,
          priority: 0,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || t('unitRules.addFailed'), 'error')
        return
      }
      setMinQty('')
      setPrice('')
      await onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(rule: ProductUnitRule) {
    setBusy(true)
    try {
      const res = await fetch(`${rulesUrl(productId, unitId, unitVariantId)}/${rule.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !rule.is_active }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || t('unitRules.updateFailed'), 'error')
        return
      }
      await onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function deleteRule(rule: ProductUnitRule) {
    const ok = await confirm({ message: t('unitRules.deleteConfirm'), variant: 'danger', confirmLabel: tc('actions.delete') })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`${rulesUrl(productId, unitId, unitVariantId)}/${rule.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || t('unitRules.deleteFailed'), 'error')
        return
      }
      await onChanged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border border-border-default rounded-lg bg-surface">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2 max-md:min-h-control text-start"
      >
        <span className="text-[11px] font-bold uppercase tracking-wide text-foreground-secondary">
          {t('unitRules.title')}
          <span className="ms-2 text-[10px] font-normal normal-case text-foreground-muted">
            {tieredRules.length === 0
              ? t('unitRules.noTiers')
              : t('unitRules.tierCount', { count: tieredRules.length })}
          </span>
        </span>
        <span className="text-foreground-muted text-xs">{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-2 border-t border-border-default pt-2">
          {tieredRules.length === 0 ? (
            <p className="text-[11px] text-foreground-muted italic">
              {t('unitRules.emptyState')}
            </p>
          ) : (
            <div className="space-y-1">
              {tieredRules.map(rule => {
                const tiers: Tier[] = Array.isArray(rule.config?.tiers) ? rule.config.tiers : []
                return (
                  <div
                    key={rule.id}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded border ${
                      rule.is_active
                        ? 'border-border-default bg-surface-elevated'
                        : 'border-dashed border-border-secondary bg-surface opacity-60'
                    }`}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wide bg-accent-500/10 text-accent-600 px-1.5 py-0.5 rounded">
                      {rule.rule_type}
                    </span>
                    <span className="min-w-0 flex-1 text-[11px] text-foreground">
                      {tiers.length === 0 ? (
                        <span className="italic text-foreground-muted">{t('unitRules.emptyConfig')}</span>
                      ) : (
                        tiers.map((tier, i) => (
                          <span key={i} className="me-2">
                            ≥{tier.min_qty} {unitLabel}: {sign}
                            {f.number(Number(tier.price), {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        ))
                      )}
                    </span>
                    <span className="text-[10px] text-foreground-muted">p{rule.priority}</span>
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleActive(rule)}
                          disabled={busy}
                          className={`text-[10px] px-2 py-0.5 rounded border disabled:opacity-50 ${
                            rule.is_active
                              ? 'border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-900/20'
                              : 'border-border-secondary text-foreground-muted'
                          }`}
                          title={rule.is_active ? t('unitRules.activeTitle') : t('unitRules.inactiveTitle')}
                        >
                          {rule.is_active ? t('unitRules.on') : t('unitRules.off')}
                        </button>
                        <IconButton icon={Trash2} label={tc('actions.delete')} variant="danger" size="sm" disabled={busy} onClick={() => deleteRule(rule)} />
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {canWrite && (
            <>
              <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end pt-1">
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('unitRules.minQty')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={minQty}
                    onChange={e => setMinQty(e.target.value)}
                    className={inputCls}
                    placeholder={t('unitRules.minQtyPlaceholder', { unit: unitLabel })}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-foreground-muted mb-0.5">{india ? t('unitRules.priceExGst') : t('products.abroad.price')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={price}
                    onChange={e => setPrice(e.target.value)}
                    className={inputCls}
                    placeholder={t('unitRules.perUnit', { unit: unitLabel })}
                  />
                </div>
                <button
                  type="button"
                  onClick={addTier}
                  disabled={busy}
                  className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-white bg-accent-500 hover:bg-accent-600 rounded disabled:opacity-50"
                >
                  {t('unitRules.addTier')}
                </button>
              </div>
              <p className="text-[10px] text-foreground-muted">
                {t('unitRules.hint')}
              </p>
              <p className="text-[10px] text-foreground-muted">{t('unitWords.rulesUnused')}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
