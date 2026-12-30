// A product form message as data, so it can be worded in the reader's language. Client-safe.

type Translate = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean }

/** `key` is an `admin.commerce` catalog key, `text` the English the helpers always returned. A `scope`
 *  (Pricing, Variant "x") leads the message: "scope: message". */
export interface ProductMsg {
  key: string
  values?: Record<string, string | number>
  text: string
  scope?: ProductMsg
}

export const msgEnglish = (m: ProductMsg): string => (m.scope ? `${msgEnglish(m.scope)}: ${m.text}` : m.text)

// i18n-keys: admin.commerce.productValidation.*
/** The message in the reader's language; its English where the catalog has no such key. */
export function msgText(t: Translate, m: ProductMsg): string {
  const body = t.has(m.key) ? t(m.key, m.values) : m.text
  return m.scope ? `${msgText(t, m.scope)}: ${body}` : body
}

/** The same message, once per distinct English text. */
export function distinctMsgs(msgs: ProductMsg[]): ProductMsg[] {
  const seen = new Set<string>()
  return msgs.filter(m => {
    const en = msgEnglish(m)
    if (seen.has(en)) return false
    seen.add(en)
    return true
  })
}

const K = 'productValidation.scope.'
/** The label that leads a price message. */
export const productScope = {
  pricing: (): ProductMsg => ({ key: `${K}pricing`, text: 'Pricing' }),
  variant: (name: string): ProductMsg => ({ key: `${K}variant`, values: { name }, text: `Variant "${name}"` }),
  subVariant: (name: string, variant?: string): ProductMsg =>
    variant == null
      ? { key: `${K}subVariant`, values: { name }, text: `Sub-variant "${name}"` }
      : { key: `${K}subVariantOf`, values: { name, variant }, text: `Sub-variant "${name}" of "${variant}"` },
}
