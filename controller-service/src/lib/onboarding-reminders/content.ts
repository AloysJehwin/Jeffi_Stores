import { getTranslator } from '@jeffi/i18n/load'
import type { Locale, Translate } from '@jeffi/i18n'
import { writeMail } from '@/lib/email/recipient'
import { renderOnboardingReminderEmail, type OnboardingReminderContent } from '@/lib/shared/ecom-emails'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { clickUrl, openUrl, unsubscribeUrl } from '@controller/lib/ecom-campaigns/tracking'
import { stoppedAt } from './select'

// What a reminder says. The hourly job (run.ts) sends it; the Campaigns preview renders it with sample data, so both
// come from this one builder.

const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!)
const strong = (chunks: string) => `<strong>${chunks}</strong>`

/** The "Continue setting up" link with its UTM tags (before tracking). */
export function reminderUrl(number: 1 | 2): string {
  const href = new URL('/onboard', `${ecomOrigin()}/`)
  href.searchParams.set('utm_source', 'onboarding_reminder')
  href.searchParams.set('utm_medium', 'email')
  href.searchParams.set('utm_campaign', `reminder_${number}`)
  return href.toString()
}

export async function reminderContent(
  m: { locale: Locale; t: Translate },
  who: { name: string | null; currentStep: number | null; stepKey: string | null },
  number: 1 | 2,
  token: string
): Promise<OnboardingReminderContent> {
  const { key, left } = stoppedAt(who)
  const chrome = await getTranslator(m.locale, 'email.platform')
  const last = number === 2
  const name = who.name?.trim()
  // i18n-keys: email.owner.onboardingReminder.step.*
  const step = m.t(`step.${key}`)
  return {
    locale: m.locale,
    subject: m.t(last ? 'subjectLast' : 'subject', { count: left }),
    preheader: m.t('preheader'),
    title: m.t(last ? 'titleLast' : 'title'),
    lines: [
      name ? chrome('greeting', { name: esc(name) }) : chrome('greetingThere'),
      m.t.markup('stoppedAt', { step: esc(step), strong }),
      m.t('left', { count: left }),
      m.t('saved'),
      ...(last ? [m.t('last')] : [m.t('good')]),
    ],
    cta: { href: clickUrl(token, reminderUrl(number)), label: m.t('cta') },
    unsubscribeUrl: unsubscribeUrl(token),
    unsubscribeLabel: m.t('unsubscribe'),
    openPixelUrl: openUrl(token),
  }
}

/** One reminder as the owner would see it, filled with a sample owner; nothing is sent or recorded. */
export async function previewReminder(number: 1 | 2, locale: Locale): Promise<{ subject: string; html: string }> {
  const m = await writeMail('email.owner.onboardingReminder', { locale, defaultLocale: 'en' })
  const c = await reminderContent(m, { name: 'Asha', currentStep: null, stepKey: 'bank' }, number, 'preview-token-000000')
  return { subject: c.subject, html: await renderOnboardingReminderEmail({ ...c, openPixelUrl: undefined }) }
}
