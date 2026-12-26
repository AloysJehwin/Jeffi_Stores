import type { useTranslations } from 'next-intl'
import type { StatusMap } from '@/components/admin/kit/status'
import type { EnquiryKind } from '@/lib/enquiries/sources'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export const enquiryStatus = (t: T): StatusMap => ({
  new: { label: t('enquiries.status.new'), tone: 'amber' },
  in_work: { label: t('enquiries.status.in_work'), tone: 'blue' },
  quoted: { label: t('enquiries.status.quoted'), tone: 'blue' },
  won: { label: t('enquiries.status.won'), tone: 'green' },
  lost: { label: t('enquiries.status.lost'), tone: 'muted' },
  spam: { label: t('enquiries.status.spam'), tone: 'muted' },
})

export const enquiryKind = (t: T): Record<EnquiryKind, string> => ({
  message: t('enquiries.kind.message'),
  buy_lead: t('enquiries.kind.buy_lead'),
  call: t('enquiries.kind.call'),
  catalogue: t('enquiries.kind.catalogue'),
  whatsapp: t('enquiries.kind.whatsapp'),
})
