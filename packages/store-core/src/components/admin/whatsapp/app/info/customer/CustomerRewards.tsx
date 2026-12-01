'use client'

import { useCallback, useEffect, useState } from 'react'
import { Gift, Loader2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { inr } from '@/components/admin/support/ops-api'
import { Btn, Section } from '@/components/admin/support/ops-ui'
import type { ChatRewards } from '@/lib/whatsapp/customer-money'
import { fillComposer } from '../../composer-bridge'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from '../../thread/api'
import { field } from './api'

/** A personal coupon (confirm row, then create and post), plus loyalty / referral / game texts prefilled into the message box. */
export default function CustomerRewards({ chatId, windowOpen }: { chatId: string; windowOpen: boolean }) {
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

  if (!canRead) return null

  const amount = Number(value)
  const valid = Number.isFinite(amount) && amount > 0 && (type === 'fixed' || amount <= 100) && Number(minOrder) >= 0 && Number(days) >= 1 && Number(days) <= 365
  const offer = type === 'percentage' ? `${amount}% off` : `${inr(amount)} off`

  const create = async () => {
    setBusy(true)
    setError(null)
    const r = await wa.api<{ code: string }>(chatPath(chatId, 'coupon'), 'POST', { discountType: type, value: amount, minOrder: Number(minOrder) || 0, validDays: Math.floor(Number(days)) })
    setBusy(false)
    setConfirming(false)
    if (r.ok) {
      setMade(r.data.code)
      toast.success('Coupon sent')
    } else setError(isWindowClosed(r) ? WINDOW_CLOSED : r.error ?? 'Could not create the coupon')
  }
  const prefill = (text: string) => {
    if (!fillComposer(chatId, text)) toast.error('Open this chat to write the message')
  }
  const l = rewards?.loyalty
  const closed = !windowOpen

  return (
    <Section title="Coupons & rewards" defaultOpen={false}>
      {!rewards ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" />
      ) : (
        <>
          {l && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground-secondary">
              <span className="min-w-0">
                {l.points.toLocaleString('en-IN')} points · {l.tier}
                <span className="text-foreground-muted"> · worth {inr(l.points * l.pointValue)}</span>
              </span>
              {canChat && (
                <Btn onClick={() => prefill(`You have ${l.points.toLocaleString('en-IN')} reward points (worth ${inr(l.points * l.pointValue)}) in your account.`)}>Send balance</Btn>
              )}
            </div>
          )}
          {canChat && (rewards.referralUrl || rewards.gameUrl) && (
            <div className="flex flex-wrap gap-1.5">
              {rewards.referralUrl && <Btn onClick={() => prefill(`Share this link with your friends: ${rewards.referralUrl}`)}>Send referral link</Btn>}
              {rewards.gameUrl && <Btn onClick={() => prefill(`Play our rewards game and win a prize: ${rewards.gameUrl}`)}>Send rewards game link</Btn>}
            </div>
          )}
          {canCoupon && (
            <div className="space-y-1.5 border-t border-border-default pt-2">
              <p className="flex items-center gap-1 text-xs font-medium text-foreground-secondary"><Gift className="h-3 w-3" /> Personal coupon</p>
              <div className="flex flex-wrap gap-1.5">
                <select className={`${field} flex-none`} value={type} aria-label="Discount type" onChange={e => { setType(e.target.value as 'percentage' | 'fixed'); setConfirming(false) }}>
                  <option value="percentage">Percent off</option>
                  <option value="fixed">₹ off</option>
                </select>
                <input className={`${field} w-16 flex-none`} inputMode="decimal" value={value} aria-label="Discount value" onChange={e => { setValue(e.target.value); setConfirming(false) }} />
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-foreground-muted">
                <label className="flex items-center gap-1">Min order ₹<input className={`${field} w-20 flex-none`} inputMode="decimal" value={minOrder} aria-label="Minimum order" onChange={e => { setMinOrder(e.target.value); setConfirming(false) }} /></label>
                <label className="flex items-center gap-1">Valid<input className={`${field} w-14 flex-none`} inputMode="numeric" value={days} aria-label="Valid days" onChange={e => { setDays(e.target.value); setConfirming(false) }} />days</label>
              </div>
              {!confirming ? (
                <Btn primary disabled={!valid || closed} onClick={() => setConfirming(true)} title={closed ? WINDOW_CLOSED : undefined}>Create &amp; send</Btn>
              ) : (
                <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                  <p>Create a single-use code for {offer}{Number(minOrder) > 0 ? ` on orders above ${inr(Number(minOrder))}` : ''}, valid {Math.floor(Number(days))} days, and send it in this chat?</p>
                  <div className="flex gap-1.5">
                    <Btn primary busy={busy} onClick={() => void create()}>Confirm &amp; send</Btn>
                    <Btn disabled={busy} onClick={() => setConfirming(false)}>Cancel</Btn>
                  </div>
                </div>
              )}
              {closed && <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-400">{WINDOW_CLOSED}</p>}
              {error && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
              {made && <p className="text-[11px] text-emerald-700 dark:text-emerald-400 [overflow-wrap:anywhere]">Sent code {made}.</p>}
            </div>
          )}
          {!l && !rewards.referralUrl && !rewards.gameUrl && !canCoupon && <p className="text-xs text-foreground-muted">No rewards programs are on for this store.</p>}
        </>
      )}
    </Section>
  )
}
