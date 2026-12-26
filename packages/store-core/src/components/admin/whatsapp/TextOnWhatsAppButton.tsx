'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { moneyText } from '@/components/admin/support/ops-api'
import { firstNameOf } from '@/components/admin/support/templates'
import type { OrderChatInfo } from '@/lib/whatsapp/order-chat-types'
import WhatsAppTextDialog from './WhatsAppTextDialog'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const DEFAULT_CLS = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'

/** The editable first message: greeting, the order with its lines and total, and the customer's link to it. */
export function orderDraft(i: OrderChatInfo, t: T, currency?: string): string {
  const name = firstNameOf(i.customer.name)
  const names = i.order.items.map(x => `${x.name} × ${Number(x.qty)}`).join(', ')
  const more = i.order.itemCount - i.order.items.length
  const items = more > 0 ? t('waApp.orderChat.draftMore', { items: names, count: more }) : names
  return [
    name ? t('waApp.orderChat.draftHello', { name }) : t('waApp.orderChat.draftHelloNoName'),
    t('waApp.orderChat.draftAbout', { number: i.order.number, total: moneyText(i.order.total, currency), items }),
    i.order.link ? t('waApp.orderChat.draftLink', { link: i.order.link }) : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Order header action: texts the customer from the store's own linked WhatsApp number, with the order attached. */
export default function TextOnWhatsAppButton({ orderId, className = DEFAULT_CLS }: { orderId: string; className?: string }) {
  const t = useTranslations('admin.customers')
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const canWrite = useCanWrite('whatsapp')
  const canOrders = useHasScope('orders:read')
  const [open, setOpen] = useState(false)

  // WhatsApp reaches Indian numbers only: a store abroad writes by email.
  if (!india || !canWrite || !canOrders) return null

  const label = t('waApp.orderChat.button')

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={() => setOpen(true)} aria-label={label} title={t('waApp.orderChat.title')} className={`${className} whitespace-nowrap ${phoneIcon}`}>
        <MessageCircle className="h-4 w-4 max-md:text-green-600" />
        {label}
      </button>
      <WhatsAppTextDialog<OrderChatInfo>
        open={open}
        onClose={() => setOpen(false)}
        url={`/api/admin/whatsapp/order-chat/${orderId}`}
        title={label}
        describe={i => t('waApp.orderChat.description', { number: i.order.number })}
        draft={i => orderDraft(i, t, currency)}
        topic={i => t('waApp.orderChat.topic', { number: i.order.number })}
        words={{
          loadFailed: t('waApp.orderChat.loadFailed'),
          messageHint: t('waApp.orderChat.messageHint'),
          noteHint: t('waApp.orderChat.noteHint'),
          noPhone: t('waApp.orderChat.state.no_phone'),
        }}
      />
    </span>
  )
}
