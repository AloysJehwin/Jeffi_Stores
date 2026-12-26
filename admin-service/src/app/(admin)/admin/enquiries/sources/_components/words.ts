import type { useTranslations } from 'next-intl'
import type { EnquirySource } from '@/lib/enquiries/sources'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const PROBLEMS = ['key', 'missing', 'too_often', 'range', 'refused', 'answer', 'down'] as const

/** What is wrong with a source, in words. */
export function problemText(t: T, code: string, source: string): string {
  // i18n-keys: admin.customers.enquiries.problem.*
  const known = PROBLEMS.find(p => p === code) ?? 'refused'
  return t(`enquiries.problem.${known}`, { source })
}

/** What the seller does at the site, in order. */
export function sourceSteps(t: T, source: EnquirySource): string[] {
  if (source === 'indiamart') return [t('enquiries.sources.indiamart.steps.address'), t('enquiries.sources.indiamart.steps.key'), t('enquiries.sources.indiamart.steps.test')]
  if (source === 'tradeindia') return [t('enquiries.sources.tradeindia.steps.open'), t('enquiries.sources.tradeindia.steps.copy')]
  return [t('enquiries.sources.justdial.steps.send'), t('enquiries.sources.justdial.steps.test')]
}

/** The names of the key fields, as the site prints them. */
export function fieldLabel(t: T, source: EnquirySource, key: string): string {
  if (source === 'indiamart') return t('enquiries.sources.indiamart.fields.crm_key')
  if (key === 'userid') return t('enquiries.sources.tradeindia.fields.userid')
  if (key === 'profile_id') return t('enquiries.sources.tradeindia.fields.profile_id')
  return t('enquiries.sources.tradeindia.fields.key')
}
