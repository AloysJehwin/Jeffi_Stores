// On-demand translation of text one person wrote to another: the parts a client can use. Pure.
import { isLocale, type Locale } from '@jeffi/i18n'
import { detectScriptLocale } from './language'

export const ON_DEMAND_KINDS = ['rfq_note', 'rfq_admin_note', 'rfq_item_note', 'rfq_message', 'quotation_note'] as const
export type OnDemandKind = (typeof ON_DEMAND_KINDS)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Whether the text already reads in this language: the same script (Hindi and Marathi share Devanagari), or no letters.
 *  `source`: the store's language, what Latin letters are taken to be when it writes in them (else English). */
export function readsIn(text: string, locale: Locale, source?: Locale | null): boolean {
  const script = detectScriptLocale(text, [], source)
  if (!script) return true
  if (script === 'hi') return locale === 'hi' || locale === 'mr'
  return script === locale
}

/** `?kind=&id=&locale=` of a translate request; null when any is missing or unknown. */
export function onDemandQuery(params: URLSearchParams): { kind: OnDemandKind; id: string; locale: Locale } | null {
  const kind = params.get('kind')
  const id = params.get('id') ?? ''
  const locale = params.get('locale')
  if (!ON_DEMAND_KINDS.includes(kind as OnDemandKind) || !UUID.test(id) || !isLocale(locale)) return null
  return { kind: kind as OnDemandKind, id, locale }
}
