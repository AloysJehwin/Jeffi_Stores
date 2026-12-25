'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import type { ReferralSettings } from '@/lib/referrals/settings'
import { fieldInputCls } from '@/components/admin/kit'

const inputClass = fieldInputCls
const labelClass = 'mb-1.5 block text-xs font-medium text-foreground-secondary'
const hintClass = 'mt-1 text-xs text-foreground-muted'
const cardClass = 'rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-4'
const headingClass = 'text-sm font-semibold uppercase tracking-wide text-foreground'

function firstFieldError(body: { error?: string; fields?: Record<string, string> } | null, fallback: string): string {
  const field = body?.fields ? Object.values(body.fields)[0] : null
  return field || body?.error || fallback
}

export default function ReferralSettingsForm({ initial }: { initial: ReferralSettings }) {
  const t = useTranslations('admin.customers')
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('campaigns')
  const [rewardPoints, setRewardPoints] = useState(String(initial.rewardPoints))
  const [yearlyCap, setYearlyCap] = useState(String(initial.yearlyCap))
  const [qualifyDays, setQualifyDays] = useState(String(initial.qualifyDays))
  const [saving, setSaving] = useState(false)

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/referrals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rewardPoints: Number(rewardPoints),
          yearlyCap: Number(yearlyCap),
          qualifyDays: Number(qualifyDays),
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(firstFieldError(body, t('programs.saveFailed')), 'error')
        return
      }
      showToast(t('programs.referralForm.saved'), 'success')
      router.refresh()
    } catch {
      showToast(t('programs.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-6 max-md:space-y-4">
      <div className={cardClass}>
        <h2 className={headingClass}>{t('programs.referralForm.rewards')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 max-md:gap-4">
          <div>
            <label htmlFor="referral-points" className={labelClass}>
              {t('programs.referralForm.rewardPoints')}
            </label>
            <input
              id="referral-points"
              inputMode="numeric"
              value={rewardPoints}
              onChange={e => setRewardPoints(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>{t('programs.referralForm.rewardPointsHint')}</p>
          </div>
          <div>
            <label htmlFor="referral-cap" className={labelClass}>
              {t('programs.referralForm.yearlyCap')}
            </label>
            <input
              id="referral-cap"
              inputMode="numeric"
              value={yearlyCap}
              onChange={e => setYearlyCap(e.target.value.replace(/\D/g, '').slice(0, 4))}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>{t('programs.referralForm.yearlyCapHint')}</p>
          </div>
          <div>
            <label htmlFor="referral-days" className={labelClass}>
              {t('programs.referralForm.qualifyDays')}
            </label>
            <input
              id="referral-days"
              inputMode="numeric"
              value={qualifyDays}
              onChange={e => setQualifyDays(e.target.value.replace(/\D/g, '').slice(0, 3))}
              disabled={!canWrite}
              className={inputClass}
            />
            <p className={hintClass}>
              {t('programs.referralForm.qualifyDaysHint')}
            </p>
          </div>
        </div>
      </div>

      {canWrite ? (
        <button
          type="submit"
          disabled={saving}
          className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-60"
        >
          {saving ? t('programs.saving') : t('programs.saveSettings')}
        </button>
      ) : (
        <p className="text-xs text-foreground-muted">{t('programs.readOnly')}</p>
      )}
    </form>
  )
}
