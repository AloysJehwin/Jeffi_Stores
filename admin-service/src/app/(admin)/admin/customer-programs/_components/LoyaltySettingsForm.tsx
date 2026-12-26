'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DatePicker from '@/components/ui/DatePicker'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import type { LoyaltySettings } from '@/lib/loyalty/settings'
import { fieldInputCls } from '@/components/admin/kit'
import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

const inputClass = fieldInputCls
const labelClass = 'mb-1.5 block text-xs font-medium text-foreground-secondary'
const hintClass = 'mt-1 text-xs text-foreground-muted'
const cardClass = 'rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-4'
const headingClass = 'text-sm font-semibold uppercase tracking-wide text-foreground'

interface TierRow {
  key: string
  name: string
  minPoints: string
  multiplier: string
}

function firstFieldError(body: { error?: string; fields?: Record<string, string> } | null, fallback: string): string {
  const field = body?.fields ? Object.values(body.fields)[0] : null
  return field || body?.error || fallback
}

export default function LoyaltySettingsForm({ initial }: { initial: LoyaltySettings }) {
  const t = useTranslations('admin.customers')
  // i18n-keys: admin.customers.programs.tiers.*
  const tierLabel = (key: string) => t(`programs.tiers.${key}`)
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('campaigns')
  // Points are earned and redeemed in the store's own currency.
  const india = useStoreIsIndia()
  const sign = currencySymbol(useStoreConfig().region?.currency || DEFAULT_CURRENCY)
  const [rupeesPerPoint, setRupeesPerPoint] = useState(String(initial.rupeesPerPoint))
  const [pointValue, setPointValue] = useState(String(initial.pointValue))
  const [creditDelayDays, setCreditDelayDays] = useState(String(initial.creditDelayDays))
  const [minRedeemPoints, setMinRedeemPoints] = useState(String(initial.minRedeemPoints))
  const [countFrom, setCountFrom] = useState(initial.countFrom ?? '')
  const [tiers, setTiers] = useState<TierRow[]>(
    initial.tiers
      .filter(tier => tier.key !== 'bronze')
      .map(tier => ({
        key: tier.key,
        name: tier.name,
        minPoints: String(tier.minPoints),
        multiplier: String(tier.multiplier),
      }))
  )
  const [saving, setSaving] = useState(false)
  const [recalculating, setRecalculating] = useState(false)

  const patchTier = (key: string, patch: Partial<TierRow>) =>
    setTiers(rows => rows.map(row => (row.key === key ? { ...row, ...patch } : row)))

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/loyalty', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rupeesPerPoint: Number(rupeesPerPoint),
          pointValue: Number(pointValue),
          creditDelayDays: Number(creditDelayDays),
          minRedeemPoints: Number(minRedeemPoints),
          countFrom: countFrom || null,
          tiers: tiers.map(row => ({
            key: row.key,
            minPoints: Number(row.minPoints),
            multiplier: Number(row.multiplier),
          })),
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(firstFieldError(body, t('programs.saveFailed')), 'error')
        return
      }
      showToast(t('programs.loyaltyForm.saved'), 'success')
      router.refresh()
    } catch {
      showToast(t('programs.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const recalculate = async () => {
    if (recalculating) return
    setRecalculating(true)
    try {
      const res = await fetch('/api/admin/loyalty/recalculate', { method: 'POST' })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(body?.error || t('programs.loyaltyForm.recalcFailed'), 'error')
        return
      }
      showToast(
        t('programs.loyaltyForm.recalcDone', {
          users: String(body.users),
          earned: String(body.earned),
          reversed: String(body.reversed),
          upgrades: String(body.upgrades),
        }),
        'success'
      )
      router.refresh()
    } catch {
      showToast(t('programs.loyaltyForm.recalcFailed'), 'error')
    } finally {
      setRecalculating(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-6 max-md:space-y-4">
      <div className={cardClass}>
        <h2 className={headingClass}>{t('programs.loyaltyForm.earningTitle')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 max-md:gap-4">
          <div>
            <label className={labelClass}>{india ? t('programs.loyaltyForm.rupeesPerPoint') : t('programs.abroad.amountPerPoint', { sign })}</label>
            <input
              type="number"
              min="1"
              step="1"
              value={rupeesPerPoint}
              onChange={e => setRupeesPerPoint(e.target.value)}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>{t('programs.loyaltyForm.rupeesPerPointHint')}</p>
          </div>
          <div>
            <label className={labelClass}>{india ? t('programs.loyaltyForm.pointValue') : t('programs.abroad.pointValue', { sign })}</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={pointValue}
              onChange={e => setPointValue(e.target.value)}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>{t('programs.loyaltyForm.pointValueHint')}</p>
          </div>
          <div>
            <label className={labelClass}>{t('programs.loyaltyForm.minRedeem')}</label>
            <input
              type="number"
              min="1"
              step="1"
              value={minRedeemPoints}
              onChange={e => setMinRedeemPoints(e.target.value)}
              disabled={!canWrite}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>{t('programs.loyaltyForm.delayDays')}</label>
            <input
              type="number"
              min="0"
              max="90"
              step="1"
              value={creditDelayDays}
              onChange={e => setCreditDelayDays(e.target.value)}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>{t('programs.loyaltyForm.delayDaysHint')}</p>
          </div>
        </div>
        <div className="max-w-xs">
          <label className={labelClass}>{t('programs.loyaltyForm.countFrom')}</label>
          <DatePicker value={countFrom} onChange={setCountFrom} disabled={!canWrite} placeholder={t('programs.loyaltyForm.allPastOrders')} />
          <p className={hintClass}>
            {t('programs.loyaltyForm.countFromHint')}
            {countFrom && (
              <button type="button" onClick={() => setCountFrom('')} className="ms-2 text-accent-500 hover:underline">
                {t('programs.loyaltyForm.clear')}
              </button>
            )}
          </p>
        </div>
      </div>

      <div className={cardClass}>
        <h2 className={headingClass}>{t('programs.loyaltyForm.tiersTitle')}</h2>
        <p className="text-sm text-foreground-secondary">
          {t('programs.loyaltyForm.tiersHint')}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs uppercase tracking-wide text-foreground-muted">
                <th className="py-2 pe-4 font-medium">{t('programs.tier')}</th>
                <th className="py-2 pe-4 font-medium">{t('programs.loyaltyForm.pointsNeeded')}</th>
                <th className="py-2 font-medium">{t('programs.loyaltyForm.earningRate')}</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map(row => (
                <tr key={row.key} className="border-t border-border-default">
                  <td className="py-3 pe-4 font-medium text-foreground">{tierLabel(row.key)}</td>
                  <td className="py-3 pe-4">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={row.minPoints}
                      onChange={e => patchTier(row.key, { minPoints: e.target.value })}
                      disabled={!canWrite}
                      aria-label={t('programs.loyaltyForm.pointsNeededFor', { tier: tierLabel(row.key) })}
                      className={`${inputClass} max-w-[10rem]`}
                    />
                  </td>
                  <td className="py-3">
                    <input
                      type="number"
                      min="1"
                      max="10"
                      step="0.05"
                      value={row.multiplier}
                      onChange={e => patchTier(row.key, { multiplier: e.target.value })}
                      disabled={!canWrite}
                      aria-label={t('programs.loyaltyForm.earningRateFor', { tier: tierLabel(row.key) })}
                      className={`${inputClass} max-w-[10rem]`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {canWrite ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-60"
          >
            {saving ? t('programs.saving') : t('programs.saveSettings')}
          </button>
          <button
            type="button"
            onClick={recalculate}
            disabled={recalculating || !initial.enabled}
            className="control-md bg-surface border border-border-secondary hover:bg-surface-secondary text-foreground font-semibold transition-colors disabled:opacity-60"
          >
            {recalculating ? t('programs.loyaltyForm.recalculating') : t('programs.loyaltyForm.recalculate')}
          </button>
        </div>
      ) : (
        <p className="text-xs text-foreground-muted">{t('programs.readOnly')}</p>
      )}
    </form>
  )
}
