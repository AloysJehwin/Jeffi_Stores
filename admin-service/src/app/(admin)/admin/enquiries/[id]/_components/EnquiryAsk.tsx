'use client'

import { useState } from 'react'
import { Mail, MessageCircle, Phone, PhoneOff } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ButtonRow, Card, Field, Fields } from '@/components/admin/kit'
import { firstNameOf } from '@/components/admin/support/templates'
import WhatsAppTextDialog from '@/components/admin/whatsapp/WhatsAppTextDialog'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import type { EnquiryChatInfo } from '@/lib/enquiries/reply'
import { sourceName } from '@/lib/enquiries/sources'
import { phoneLinks } from '@/lib/showcase/phone'
import MailBuyerDialog from './MailBuyerDialog'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const btn = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'

/** The first answer, for the staff member to edit. */
export function answerDraft(t: T, b: { name: string | null; source: string; product: string | null }): string {
  const name = firstNameOf(b.name)
  return [
    name ? t('waApp.orderChat.draftHello', { name }) : t('waApp.orderChat.draftHelloNoName'),
    b.product ? t('enquiries.reply.thanksFor', { source: b.source, product: b.product }) : t('enquiries.reply.thanks', { source: b.source }),
  ].join('\n')
}

/** What the buyer wrote, and the ways to answer. */
export default function EnquiryAsk({ e, canWrite, onSent }: { e: EnquiryDetail; canWrite: boolean; onSent: () => void }) {
  const t = useTranslations('admin.customers')
  const canWhatsApp = useCanWrite('customers') && canWrite
  const canMail = useCanWrite('mailer') && canWrite
  const [open, setOpen] = useState<'whatsapp' | 'mail' | null>(null)
  const source = sourceName(e.source)
  const phone = e.buyer_phone || e.buyer_phone_alt
  const tel = phone ? phoneLinks(phone).tel : ''
  const email = e.buyer_email || e.buyer_email_alt
  const product = e.product_name || e.category_name
  const whatsapp = canWhatsApp && !!phone
  const mail = canMail && !!email

  return (
    <Card title={t('enquiries.detail.asked')}>
      <Fields>
        <Field label={t('enquiries.col.product')} value={e.product_name} />
        <Field label={t('enquiries.detail.quantity')} value={e.quantity} />
        {e.category_name && <Field label={t('enquiries.detail.category')} value={e.category_name} />}
        {e.subject && e.subject !== e.product_name && <Field label={t('enquiries.detail.subject')} value={e.subject} />}
        {e.call_seconds != null && (
          <Field label={t('enquiries.detail.callLength')} value={t('enquiries.detail.callTime', { minutes: Math.floor(e.call_seconds / 60), seconds: e.call_seconds % 60 })} />
        )}
        {e.message && <Field span={2} label={t('enquiries.detail.message')} value={<span className="whitespace-pre-line [overflow-wrap:anywhere]">{e.message}</span>} />}
      </Fields>

      {e.do_not_call && (
        <p className="mt-4 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
          <PhoneOff className="mt-0.5 h-4 w-4 shrink-0" />
          {t('enquiries.detail.doNotCall', { source })}
        </p>
      )}

      {/* One word each: on phones two of them share a line. */}
      {(tel || whatsapp || mail) && (
        <ButtonRow className="mt-4">
          {tel && (
            <a href={tel} className={btn}>
              <Phone className="h-4 w-4" />
              {t('enquiries.call')}
            </a>
          )}
          {mail && (
            <button type="button" onClick={() => setOpen('mail')} className={btn}>
              <Mail className="h-4 w-4" />
              {t('enquiries.detail.email')}
            </button>
          )}
          {whatsapp && (
            <button type="button" onClick={() => setOpen('whatsapp')} className={btn}>
              <MessageCircle className="h-4 w-4 text-green-600" />
              {t('enquiries.kind.whatsapp')}
            </button>
          )}
        </ButtonRow>
      )}

      <WhatsAppTextDialog<EnquiryChatInfo>
        open={open === 'whatsapp'}
        onClose={() => setOpen(null)}
        url={`/api/admin/enquiries/${e.id}/whatsapp`}
        title={t('waApp.orderChat.button')}
        describe={i => [i.source, i.product].filter(Boolean).join(' · ')}
        draft={i => answerDraft(t, { name: i.customer.name, source: i.source, product: i.product })}
        topic={i => (i.product ? t('enquiries.reply.topicProduct', { product: i.product }) : t('enquiries.reply.topic', { source: i.source }))}
        words={{
          loadFailed: t('enquiries.reply.loadFailed'),
          messageHint: t('enquiries.reply.messageHint'),
          noteHint: t('enquiries.reply.noteHint'),
          noPhone: t('enquiries.reply.noPhone'),
        }}
      />
      {mail && open === 'mail' && (
        <MailBuyerDialog
          url={`/api/admin/enquiries/${e.id}/mail`}
          to={email}
          subject={product ? t('enquiries.reply.subjectProduct', { product }) : t('enquiries.reply.subject', { source })}
          body={`${answerDraft(t, { name: e.buyer_name || e.buyer_company, source, product })}\n`}
          onClose={() => setOpen(null)}
          onSent={onSent}
        />
      )}
    </Card>
  )
}
