// Wraps a rendered template body in the store's branded shell (shared with the store app and documents).
// Skipped when the body already starts with <!DOCTYPE or <html — admin-authored full HTML is passed through.
import { applyMailTheme, escapeHtml, mailShell } from '@jeffi/mail-shell'
import { resolveRecipientLocale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'

/** The kicker store apps send by default (send-by-template brandFields). */
export const DEFAULT_KICKER = 'Notifications'

export interface WrapOpts {
  brand?: string
  kicker?: string
  footerContact?: string
  /** The store's postal address, above the contact line. */
  footerAddress?: string
  preheader?: string | null
  accent?: string
  /** The mail carries a reply address that is read: invite the customer to reply. */
  replyHint?: boolean
  /** The language the template went out in: the shell's own words follow it. */
  lang?: string | null
  replyHintText?: string
}

/** wrapEmail options for a mail in `lang`: its reply line and the default kicker in that language. i18n-keys: email.shell.* */
export async function shellIn(lang: string | null | undefined, kicker?: string): Promise<Pick<WrapOpts, 'lang' | 'replyHintText' | 'kicker'>> {
  const locale = lang?.trim() ? resolveRecipientLocale({ override: lang }) : 'en'
  if (locale === 'en') return { kicker }
  const t = await getTranslator(locale, 'email.shell').catch(() => null)
  if (!t) return { kicker }
  return { lang: locale, replyHintText: t('replyHint'), kicker: kicker === DEFAULT_KICKER ? t('kicker') : kicker }
}

export function wrapEmail(body: string, opts: WrapOpts): string {
  if (/^\s*<!DOCTYPE|^\s*<html/i.test(body)) return body
  const html = mailShell({
    brand: opts.brand || DEFAULT_KICKER,
    kicker: opts.kicker,
    content: body,
    footerLines: [opts.footerAddress, opts.footerContact].filter((l): l is string => !!l?.trim()).map(l => escapeHtml(l)),
    preheader: opts.preheader || undefined,
    lang: opts.lang || undefined,
    replyHintText: opts.replyHintText,
  })
  return applyMailTheme(html, { accent: opts.accent, replyHint: opts.replyHint })
}
