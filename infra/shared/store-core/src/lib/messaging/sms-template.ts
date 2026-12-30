// A library SMS template for one recipient: their language's variant when it is registered on DLT, else English.
import { pickTemplateVariant, type Locale } from '@jeffi/i18n'
import { getLibraryTemplate, type LibraryTemplate } from '@/lib/messaging/library'

export async function smsTemplate(slug: string, locale: Locale): Promise<{ template: LibraryTemplate | null; locale: Locale }> {
  const english = await getLibraryTemplate('sms', slug)
  if (locale === 'en') return { template: english, locale: 'en' }
  const own = await getLibraryTemplate('sms', slug, locale)
  const picked = pickTemplateVariant([
    ...(own && own.locale === locale ? [{ slug, locale: locale as string, approved: !!own.dlt_template_id, template: own }] : []),
    ...(english ? [{ slug, locale: 'en', approved: true, template: english }] : []),
  ], slug, locale)
  if (picked.fallback) console.warn(`[i18n] no registered ${locale} SMS variant of ${slug}; sending English`)
  return { template: picked.variant?.template ?? null, locale: picked.locale }
}
