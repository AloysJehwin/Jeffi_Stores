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
import { ANY_TEMPLATES, TEXT_SCOPE, type RecordChatInfo, type TextKind } from '@/lib/support/text/types'
import WhatsAppTextDialog from './WhatsAppTextDialog'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const DEFAULT_CLS = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'

// i18n-keys: admin.customers.waApp.orderChat.topicOf.*
// i18n-keys: admin.customers.waApp.orderChat.kind.*
const topicOf = (i: RecordChatInfo, t: T) => {
  const number = i.record.number ?? ''
  return i.kind === 'order' ? t('waApp.orderChat.topic', { number }) : t(`waApp.orderChat.topicOf.${i.kind}`, { number })
}

const describe = (i: RecordChatInfo, t: T) => {
  const number = i.record.number
  if (!number || i.kind === 'customer' || i.kind === 'supplier') return undefined
  return i.kind === 'order' ? t('waApp.orderChat.description', { number }) : t(`waApp.orderChat.kind.${i.kind}`, { number })
}

/** The editable first message: greeting, what it is about with its total (an order also its lines), and their link to it. */
export function recordDraft(i: RecordChatInfo, t: T, currency?: string): string {
  const name = firstNameOf(i.customer.name)
  const { number, total, items, itemCount, link } = i.record
  const money = total == null ? null : moneyText(total, currency)
  let about: string | null = null
  if (i.kind === 'order' && items.length) {
    const names = items.map(x => `${x.name} × ${Number(x.qty)}`).join(', ')
    const more = itemCount - items.length
    about = t('waApp.orderChat.draftAbout', { number: number ?? '', total: money ?? '', items: more > 0 ? t('waApp.orderChat.draftMore', { items: names, count: more }) : names })
  } else if (i.kind !== 'customer' && i.kind !== 'supplier') {
    about = t('waApp.orderChat.draftTopic', { topic: money ? `${topicOf(i, t)} (${money})` : topicOf(i, t) })
  }
  return [name ? t('waApp.orderChat.draftHello', { name }) : t('waApp.orderChat.draftHelloNoName'), about, link ? t('waApp.orderChat.draftLink', { link }) : null].filter(Boolean).join('\n')
}

/** Header action of a record with a phone number: texts that person from the store's own sending number, about it. */
export default function TextOnWhatsAppButton({ kind, id, className = DEFAULT_CLS }: { kind: TextKind; id: string; className?: string }) {
  const t = useTranslations('admin.customers')
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const canWrite = useCanWrite('customers')
  const canRead = useHasScope(TEXT_SCOPE[kind])
  const [open, setOpen] = useState(false)

  // WhatsApp reaches Indian numbers only: a store abroad writes by email.
  if (!india || !canWrite || !canRead) return null

  const label = t('waApp.orderChat.button')

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={() => setOpen(true)} aria-label={label} title={t('waApp.orderChat.title')} className={`${className} whitespace-nowrap ${phoneIcon}`}>
        <MessageCircle className="h-4 w-4 max-md:text-green-600" />
        {label}
      </button>
      <WhatsAppTextDialog<RecordChatInfo>
        open={open}
        onClose={() => setOpen(false)}
        url={`/api/admin/support/text/${kind}/${id}`}
        title={label}
        describe={i => describe(i, t)}
        draft={i => recordDraft(i, t, currency)}
        topic={i => topicOf(i, t)}
        fill={(i, slug) =>
          (ANY_TEMPLATES as readonly string[]).includes(slug) || i.record.number == null
            ? null
            : { '1': firstNameOf(i.customer.name), '2': i.record.number, '3': i.record.total == null ? '' : moneyText(i.record.total, currency) }
        }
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
