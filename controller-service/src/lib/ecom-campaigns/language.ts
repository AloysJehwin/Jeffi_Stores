import { LOCALES, LOCALE_INFO, matchLocale, type Locale } from '@jeffi/i18n'
import { activeWhatsAppProvider, approvedOnProvider } from '@/lib/messaging/wa-provider'
import { pool } from './suppression'

// WhatsApp and SMS go out in the person's language where that copy of the template is approved, else in English;
// messaging-service picks the copy. Emails go out as written.

const PLATFORM_TENANT = '00000000-0000-0000-0000-000000000000'

/** The language in a contact's Language column, as a code (ta, ta-IN) or a name (Tamil, தமிழ்). One we don't have is English; without the column it is undefined and the owner's saved one counts. */
export function languageOf(c: { fields?: Record<string, string> | null }): Locale | undefined {
  const v = c.fields?.language?.trim()
  if (!v) return undefined
  const name = v.toLowerCase()
  return matchLocale(v) ?? LOCALES.find(l => LOCALE_INFO[l].english.toLowerCase() === name || LOCALE_INFO[l].label.toLowerCase() === name) ?? 'en'
}

/** The languages besides English each WhatsApp template is approved in on the number that sends, by slug. */
export async function approvedLanguages(): Promise<Map<string, Locale[]>> {
  const provider = await activeWhatsAppProvider()
  const r = await pool().query(
    `SELECT f.slug, v.locale, v.provider_ref, v.approval_status, v.aws_ref, v.aws_approval_status, m.status AS meta_status
       FROM template_family f JOIN template t ON t.family_id = f.id AND t.channel = 'whatsapp' AND t.status <> 'archived'
       JOIN template_variant v ON v.template_id = t.id AND v.current_version_id IS NOT NULL
       LEFT JOIN wa_meta_templates m ON m.slug = f.slug AND m.locale = v.locale
      WHERE f.tenant_id = $1 AND f.space = 'store' AND v.locale <> 'en'`,
    [PLATFORM_TENANT]
  )
  const by = new Map<string, Set<string>>()
  for (const v of r.rows) {
    if (!approvedOnProvider(v, provider)) continue
    // The old `<slug>_hi` template is the Hindi copy.
    const slug = v.locale === 'hi' ? v.slug.replace(/_hi$/, '') : v.slug
    by.set(slug, (by.get(slug) ?? new Set()).add(v.locale))
  }
  return new Map([...by].map(([slug, has]) => [slug, LOCALES.filter(l => has.has(l))]))
}
