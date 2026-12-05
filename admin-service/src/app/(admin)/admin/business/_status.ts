import type { useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import type { StatusMap } from '@/components/admin/kit/status'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

// Real values: business_profiles.approval_status and business_rfqs.status.
export const approvalStatus = (t: T): StatusMap => ({
  pending: { label: t('business.status.pending'), tone: 'amber' },
  approved: { label: t('business.status.approved'), tone: 'green' },
  rejected: { label: t('business.status.rejected'), tone: 'red' },
})

export const rfqStatus = (t: T): StatusMap => ({
  pending: { label: t('business.status.pending'), tone: 'amber' },
  reviewed: { label: t('business.status.reviewed'), tone: 'blue' },
  negotiating: { label: t('business.status.negotiating'), tone: 'blue' },
  offer_accepted: { label: t('business.status.offer_accepted'), tone: 'green' },
  converted: { label: t('business.status.converted'), tone: 'green' },
  rejected: { label: t('business.status.rejected'), tone: 'red' },
})

export const fmtDay = (iso: string, locale: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' })
