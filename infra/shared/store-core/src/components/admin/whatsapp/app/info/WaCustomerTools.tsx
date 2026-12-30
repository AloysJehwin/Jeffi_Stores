'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, wa } from '../thread/api'
import CustomerDues from './customer/CustomerDues'
import CustomerRecord from './customer/CustomerRecord'
import CustomerRewards from './customer/CustomerRewards'

/** The matched customer's record, dues and rewards beside the chat; one line when the chat has no customer yet. */
export default function WaCustomerTools({ chat }: { chat: SupportSession; onChatChange: (c: SupportSession) => void }) {
  const t = useTranslations('admin.customers')
  const [ctx, setCtx] = useState<{ chatId: string; customerId: string | null; windowOpen: boolean } | null>(null)

  useEffect(() => {
    let live = true
    void wa.api<OpsContext>(chatPath(chat.id, 'context')).then(r => {
      if (live && r.ok) setCtx({ chatId: chat.id, customerId: r.data.customer?.id ?? null, windowOpen: r.data.window?.open ?? false })
    })
    return () => {
      live = false
    }
  }, [chat.id, chat.customer.id])

  if (!ctx || ctx.chatId !== chat.id) return null
  if (!ctx.customerId) return <p className="border-b border-border-default px-3 py-2 text-xs text-foreground-muted">{t('waApp.info.saveContact')}</p>
  return (
    <>
      <CustomerRecord customerId={ctx.customerId} />
      <CustomerDues chatId={chat.id} windowOpen={ctx.windowOpen} />
      <CustomerRewards chatId={chat.id} windowOpen={ctx.windowOpen} />
    </>
  )
}
