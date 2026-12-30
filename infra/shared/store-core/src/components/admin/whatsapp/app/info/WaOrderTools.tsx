'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/admin/support/ops-ui'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, wa } from '../thread/api'
import OrderActions from './orders/OrderActions'
import SellTools from './orders/SellTools'
import { useLiveRefresh } from '@/lib/client/live-refresh'

/** Info pane tools for the customer's orders: sell from the chat, and act on an existing order. Read-only viewers see none. */
export default function WaOrderTools({ chat }: { chat: SupportSession; onChatChange: (c: SupportSession) => void }) {
  const canWrite = useCanWrite('whatsapp')
  const t = useTranslations('admin.customers')
  const [ctx, setCtx] = useState<OpsContext | null>(null)

  const load = useCallback(async () => {
    const r = await wa.api<OpsContext>(chatPath(chat.id, 'context'))
    if (r.ok) setCtx(r.data)
  }, [chat.id])

  useEffect(() => {
    setCtx(null)
    if (canWrite) load()
  }, [canWrite, load])
  useLiveRefresh(() => void load().catch(() => {}), canWrite)

  if (!canWrite) return null
  return (
    <>
      <Section title={t('waApp.info.sell')}>
        <SellTools chat={chat} ctx={ctx} reload={load} />
      </Section>
      <Section title={t('waApp.info.orderActions')} defaultOpen={false}>
        <OrderActions chat={chat} ctx={ctx} reload={load} />
      </Section>
    </>
  )
}
