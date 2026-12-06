import type { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import type { Tone } from '@/components/admin/kit/tones'

// Shared tone maps for customer rows (list, mobile list, view).

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export const customerStatus = (c: { is_flagged?: boolean; is_active?: boolean }, t: T): { label: string; tone: Tone } =>
  c.is_flagged
    ? { label: t('customers.status.flagged'), tone: 'red' }
    : c.is_active
      ? { label: t('customers.status.active'), tone: 'green' }
      : { label: t('customers.status.inactive'), tone: 'amber' }

export const businessTone = (status: string | null | undefined): Tone =>
  status === 'approved' ? 'blue' : status === 'rejected' ? 'red' : 'amber'

export const businessLabel = (status: string | null | undefined, t: T) =>
  status === 'approved'
    ? t('customers.biz.business')
    : status === 'rejected'
      ? t('customers.biz.businessRejected')
      : t('customers.biz.businessPending')

export const partnerLabel = (status: string | null | undefined, t: T) =>
  status === 'approved'
    ? t('customers.biz.partner')
    : status === 'rejected'
      ? t('customers.biz.partnerRejected')
      : t('customers.biz.partnerPending')

export const healthTone = (score: number | null | undefined): Tone =>
  score == null ? 'muted' : score >= 70 ? 'green' : score >= 40 ? 'amber' : 'red'

export const fullName = (c: { first_name?: string | null; last_name?: string | null }, fallback: string) =>
  [c.first_name, c.last_name].filter(Boolean).join(' ') || fallback

export const inr = (v: unknown) => `₹${formatNumber(Number(v || 0), { maximumFractionDigits: 0 })}`
