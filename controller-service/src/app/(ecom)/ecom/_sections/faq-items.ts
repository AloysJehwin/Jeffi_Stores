import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { SHOWCASE_PRICE_INR, SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'

export interface QA {
  q: string
  a: string
}

// The domain and pricing answers come from the plans (the page passes them in).
export const faqs = (t: (key: any, values?: any) => string, domainAnswer: string, pricingNote: string): QA[] => [
  { q: t('site.faq.domainQ'), a: domainAnswer },
  { q: t('site.faq.pricingQ'), a: t('site.faq.pricingA', { note: pricingNote }) },
  { q: t('site.faq.trialQ'), a: t('site.faq.trialA', { days: SHOWCASE_TRIAL_DAYS, price: formatPlatformMoney(SHOWCASE_PRICE_INR, { fractionDigits: 0 }) }) },
  { q: t('site.faq.documentsQ'), a: t('site.faq.documentsA') },
  { q: t('site.faq.noGstQ'), a: t('site.faq.noGstA') },
  { q: t('site.faq.paymentsQ'), a: t('site.faq.paymentsA') },
  { q: t('site.faq.invoicesQ'), a: t('site.faq.invoicesA') },
  { q: t('site.faq.deliveryQ'), a: t('site.faq.deliveryA') },
  { q: t('site.faq.catalogueQ'), a: t('site.faq.catalogueA') },
  { q: t('site.faq.supportQ'), a: t('site.faq.supportA') },
]
