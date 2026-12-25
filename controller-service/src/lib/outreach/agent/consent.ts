import type { CustomToolSpec, LlmToolSchema } from './types'

// On a call, a yes to WhatsApp rides on the send itself: one tool call records the consent and sends, so nothing
// waits on a second round trip (or on the model remembering recordConsent first).
export const CONSENT_TOOLS: ReadonlySet<string> = new Set([
  'startPreview',
  'publishSite',
  'sendLink',
  'sendWhatsAppTemplate',
  'sendReviewLink',
  'sendCheckoutLink',
  'sendPaymentLink',
  'sendProductLink',
])

export const CONSENT_REFUSALS: ReadonlySet<string> = new Set(['no_whatsapp_consent', 'no_consent'])

const PROPS = {
  whatsapp_consent: {
    type: 'boolean',
    description: 'true when they have just agreed on this call to get this on WhatsApp on this number; the send records that consent',
  },
  consent_quote: { type: 'string', description: 'their exact words agreeing', maxLength: 300 },
}

/** One send's schema with whatsapp_consent and consent_quote added. */
export function withConsent(t: LlmToolSchema): LlmToolSchema {
  const props = (t.input_schema.properties as Record<string, unknown> | undefined) ?? {}
  return {
    ...t,
    description: `${t.description} If they just agreed to WhatsApp, pass whatsapp_consent true with their words: no separate recordConsent call.`,
    input_schema: { ...t.input_schema, properties: { ...props, ...PROPS } },
  }
}

/** Voice schemas: the WhatsApp sends gain whatsapp_consent and consent_quote. */
export const withConsentArgs = (schemas: LlmToolSchema[]): LlmToolSchema[] => schemas.map(t => (CONSENT_TOOLS.has(t.name) ? withConsent(t) : t))

/** Whether a canvas tool takes their yes with it: a node that sends to them on WhatsApp, or that goes by a catalog send's name. */
export const nodeTakesConsent = (t: Pick<CustomToolSpec, 'kind' | 'name' | 'consent'>): boolean => t.kind === 'node' && (!!t.consent || CONSENT_TOOLS.has(t.name))

/** Whether this tool's schema takes their yes with it. */
export const takesConsent = (t: LlmToolSchema): boolean => 'whatsapp_consent' in ((t.input_schema.properties as Record<string, unknown> | undefined) ?? {})

/** Tells the model how to get past a missing consent instead of retrying the same call. */
export const consentHint = (error: string, tool: string): string => `${error}: ask once; when they agree, call ${tool} again with whatsapp_consent true and their words`

/** The consent a voice send carries, if any. */
export function consentArgs(args: unknown): { agreed: boolean; quote: string | null } {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const quote = typeof a.consent_quote === 'string' && a.consent_quote.trim() ? a.consent_quote.trim().slice(0, 300) : null
  return { agreed: a.whatsapp_consent === true, quote }
}
