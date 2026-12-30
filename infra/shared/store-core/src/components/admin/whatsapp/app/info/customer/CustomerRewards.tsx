'use client'

import { useCallback, useEffect, useState } from 'react'
import { Gift, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { numStr } from '@/components/admin/kit/format'
import { formatNumber } from '@jeffi/i18n'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useMoneyText } from '@/components/admin/support/ops-api'
import { Btn, Section } from '@/components/admin/support/ops-ui'
import type { ChatRewards } from '@/lib/whatsapp/customer-money'
import { fillComposer } from '../../composer-bridge'
import { chatPath, isWindowClosed, wa } from '../../thread/api'
import { field } from './api'
import { useLiveRefresh } from '@/lib/client/live-refresh'

/** A personal coupon (confirm row, then create and post), plus loyalty / referral / game texts prefilled into the message box. */
export default function CustomerRewards({ chatId, windowOpen }: { chatId: string; windowOpen: boolean }) {
  const currency = useStoreConfig().region?.currency
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const canRead = useHasScope('customers:read')
  const canChat = useCanWrite('whatsapp')
  const canCouponScope = useHasScope('coupons:write')
  const canCoupon = canCouponScope && canChat
  const [rewards, setRewards] = useState<ChatRewards | null>(null)
  const [type, setType] = useState<'percentage' | 'fixed'>('percentage')
  const [value, setValue] = useState('10')
  const [minOrder, setMinOrder] = useState('0')
  const [days, setDays] = useState('30')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await wa.api<ChatRewards>(chatPath(chatId, 'rewards'))
    if (r.ok) setRewards(r.data)
  }, [chatId])
  useEffect(() => {
    if (canRead) void load()
  }, [canRead, load])
  useLiveRefresh(() => void load().catch(() => {}), canRead)

  if (!canRead) return null

  const amount = Number(value)
  const valid = Number.isFinite(amount) && amount > 0 && (type === 'fixed' || amount <= 100) && Number(minOrder) >= 0 && Number(days) >= 1 && Number(days) <= 365
  const lasts = Math.floor(Number(days))
  const above = Number(minOrder) > 0 ? money(Number(minOrder)) : null
  const terms = { count: lasts, n: formatNumber(lasts) }
  const question = () => {
    if (type === 'percentage') return above ? t('waApp.rewards.confirm.percentAbove', { ...terms, value: String(amount), min: above }) : t('waApp.rewards.confirm.percent', { ...terms, value: String(amount) })
    return above ? t('waApp.rewards.confirm.fixedAbove', { ...terms, amount: money(amount), min: above }) : t('waApp.rewards.confirm.fixed', { ...terms, amount: money(amount) })
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    const r = await wa.api<{ code: string }>(chatPath(chatId, 'coupon'), 'POST', { discountType: type, value: amount, minOrder: Number(minOrder) || 0, validDays: Math.floor(Number(days)) })
    setBusy(false)
    setConfirming(false)
    if (r.ok) {
      setMade(r.data.code)
      toast.success(t('waApp.rewards.sent'))
    } else setError(isWindowClosed(r) ? t('waApp.windowClosed') : r.error ?? t('waApp.rewards.createFailed'))
  }
  const prefill = (text: string) => {
    if (!fillComposer(chatId, text)) toast.error(t('waApp.rewards.openChat'))
  }
  const l = rewards?.loyalty
  const closed = !windowOpen

  return (
    <Section title={t('waApp.rewards.title')} defaultOpen={false}>
      {!rewards ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" />
      ) : (
        <>
          {l && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground-secondary">
              <span className="min-w-0">
                {t('waApp.rewards.points', { count: l.points, n: formatNumber(l.points), tier: l.tier })}
                <span className="text-foreground-muted"> · {t('waApp.rewards.worth', { amount: money(l.points * l.pointValue) })}</span>
              </span>
              {canChat && (
                <Btn onClick={() => prefill(`You have ${numStr(l.points, currency)} reward points (worth ${money(l.points * l.pointValue)}) in your account.`)}>{t('waApp.rewards.sendBalance')}</Btn>
              )}
            </div>
          )}
          {canChat && (rewards.referralUrl || rewards.gameUrl) && (
            <div className="flex flex-wrap gap-1.5">
              {rewards.referralUrl && <Btn onClick={() => prefill(`Share this link with your friends: ${rewards.referralUrl}`)}>{t('waApp.rewards.sendReferral')}</Btn>}
              {rewards.gameUrl && <Btn onClick={() => prefill(`Play our rewards game and win a prize: ${rewards.gameUrl}`)}>{t('waApp.rewards.sendGame')}</Btn>}
            </div>
          )}
          {canCoupon && (
            <div className="space-y-1.5 border-t border-border-default pt-2">
              <p className="flex items-center gap-1 text-xs font-medium text-foreground-secondary"><Gift className="h-3 w-3" /> {t('waApp.rewards.personal')}</p>
              <div className="flex flex-wrap gap-1.5">
                <AdminSelect xs className="w-28 flex-none" ariaLabel={t('waApp.rewards.discountType')} value={type} onChange={v => { setType(v as 'percentage' | 'fixed'); setConfirming(false) }} options={[{ value: 'percentage', label: t('waApp.rewards.percentOff') }, { value: 'fixed', label: t('waApp.rewards.rupeeOff') }]} />
                <input className={`${field} w-16 flex-none`} inputMode="decimal" value={value} aria-label={t('waApp.rewards.discountValue')} onChange={e => { setValue(e.target.value); setConfirming(false) }} />
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-foreground-muted">
                <label className="flex items-center gap-1">{t('waApp.rewards.minOrderRupee')}<input className={`${field} w-20 flex-none`} inputMode="decimal" value={minOrder} aria-label={t('waApp.rewards.minOrder')} onChange={e => { setMinOrder(e.target.value); setConfirming(false) }} /></label>
                <label className="flex items-center gap-1">{t('waApp.rewards.valid')}<input className={`${field} w-14 flex-none`} inputMode="numeric" value={days} aria-label={t('waApp.rewards.validDays')} onChange={e => { setDays(e.target.value); setConfirming(false) }} />{t('waApp.rewards.days')}</label>
              </div>
              {!confirming ? (
                <Btn primary disabled={!valid || closed} onClick={() => setConfirming(true)} title={closed ? t('waApp.windowClosed') : undefined}>{t('waApp.rewards.createSend')}</Btn>
              ) : (
                <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                  <p>{question()}</p>
                  <div className="flex gap-1.5">
                    <Btn primary busy={busy} onClick={() => void create()}>{t('waApp.rewards.confirmSend')}</Btn>
                    <Btn disabled={busy} onClick={() => setConfirming(false)}>{t('waApp.cancel')}</Btn>
                  </div>
                </div>
              )}
              {closed && <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-400">{t('waApp.windowClosed')}</p>}
              {error && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
              {made && <p className="text-[11px] text-emerald-700 dark:text-emerald-400 [overflow-wrap:anywhere]">{t('waApp.rewards.sentCode', { code: made })}</p>}
            </div>
          )}
          {!l && !rewards.referralUrl && !rewards.gameUrl && !canCoupon && <p className="text-xs text-foreground-muted">{t('waApp.rewards.none')}</p>}
        </>
      )}
    </Section>
  )
}
