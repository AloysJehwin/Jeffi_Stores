'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useMoneyText } from '@/components/admin/support/ops-api'
import { Btn, Pill, Section } from '@/components/admin/support/ops-ui'
import type { ChatDues } from '@/lib/whatsapp/customer-money'
import { chatPath, isWindowClosed, wa } from '../../thread/api'
import { storeDate } from './api'
import { useLiveRefresh } from '@/lib/client/live-refresh'

/** Unpaid orders (age, due), the total, the credit limit and used; "Send statement" posts one message with a payment link per order. */
export default function CustomerDues({ chatId, windowOpen }: { chatId: string; windowOpen: boolean }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const toast = useActionToast()
  const canOrders = useHasScope('orders:read')
  const canMoney = useHasScope('financial:read')
  const allowed = canOrders && canMoney
  const canSend = useCanWrite('whatsapp')
  const [dues, setDues] = useState<ChatDues | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await wa.api<ChatDues>(chatPath(chatId, 'statement'))
    if (r.ok) setDues(r.data)
  }, [chatId])
  useEffect(() => {
    if (allowed) void load()
  }, [allowed, load])
  useLiveRefresh(() => void load().catch(() => {}), allowed)

  if (!allowed) return null

  const send = async () => {
    setBusy(true)
    setNote(null)
    const r = await wa.api(chatPath(chatId, 'statement'), 'POST')
    setBusy(false)
    if (r.ok) toast.success(t('waApp.dues.sent'))
    else if (isWindowClosed(r)) setNote(t('waApp.windowClosed'))
    else toast.error(r.error ?? t('waApp.dues.sendFailed'))
  }
  const closed = !windowOpen

  return (
    <Section title={t('waApp.dues.title')} count={dues?.orders.length} defaultOpen={false}>
      {!dues ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" />
      ) : (
        <>
          {dues.orders.length === 0 ? (
            <p className="text-xs text-foreground-muted">{t('waApp.dues.none')}</p>
          ) : (
            <div className="space-y-1">
              {dues.orders.map(o => (
                <div key={o.id} className="flex items-center gap-1.5 text-xs">
                  <span className="min-w-0 flex-1 text-foreground-secondary">
                    #{o.number} <span className="text-foreground-muted">· {storeDate(o.date, locale, timeZone)} · {t('waApp.dues.ageDays', { n: o.ageDays })}</span>
                  </span>
                  {o.overdue && <Pill tone="red">{t('waApp.dues.overdue')}</Pill>}
                  <span className="shrink-0 whitespace-nowrap font-medium text-foreground-primary">{money(o.due)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-border-default pt-1 text-xs font-semibold">
                <span>{t('waApp.dues.total')}</span>
                <span>{money(dues.totalDue)}</span>
              </div>
            </div>
          )}
          {dues.credit && (
            <p className="text-xs text-foreground-secondary">
              {t('waApp.dues.credit', { limit: money(dues.credit.limit), used: money(dues.credit.used), available: money(dues.credit.available) })}{' '}
              {dues.credit.overLimit && <Pill tone="red">{t('waApp.dues.overLimit')}</Pill>}
            </p>
          )}
          {canSend && dues.orders.length > 0 && (
            <>
              <Btn primary busy={busy} disabled={closed} onClick={() => void send()} title={closed ? t('waApp.windowClosed') : t('waApp.dues.postHint')}>
                <Send className="h-3 w-3" /> {t('waApp.dues.send')}
              </Btn>
              {(closed || note) && <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-400">{note ?? t('waApp.windowClosed')}</p>}
              {!dues.paymentLinks && !closed && <p className="text-[11px] text-foreground-muted">{t('waApp.dues.noLinks')}</p>}
            </>
          )}
        </>
      )}
    </Section>
  )
}
