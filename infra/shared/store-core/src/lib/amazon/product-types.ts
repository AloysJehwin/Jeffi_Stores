// Product Type Definitions API 2020-09-01: what Amazon requires of a product type, so a dry run can say what a
// mapped listing lacks. Advice only: a failure here (role, network, throttling) is dropped, never raised.
import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { spApiHostFor, spApiRequest } from './client'
import type { AmazonListing } from '@/lib/channel-standard/amazon'

const BASE = '/definitions/2020-09-01/productTypes'
const INDIA_MARKETPLACE = 'A21TJRUUN4KGV'
const TTL_MS = 6 * 3_600_000
const TIMEOUT_MS = 8000

// Elsewhere Amazon's own default locale applies.
const localeFor = (marketplaceId: string) => (marketplaceId === INDIA_MARKETPLACE ? 'en_IN' : undefined)

export interface ProductTypeSummary {
  name: string
  displayName?: string
}

/** Product types for a title (Amazon's recommendation) or for keywords; the API refuses both together. */
export async function searchDefinitionsProductTypes(by: { itemName?: string; keywords?: string }): Promise<ProductTypeSummary[]> {
  const { marketplaceId } = await resolveAmazonCreds()
  const locale = localeFor(marketplaceId)
  const res = await spApiRequest('GET', BASE, { query: { marketplaceIds: marketplaceId, itemName: by.itemName, keywords: by.keywords, locale, searchLocale: locale } })
  return res?.productTypes ?? []
}

/** The definition of one product type; its JSON schema is behind `schema.link.resource`. */
export async function getDefinitionsProductType(productType: string, requirements: AmazonListing['requirements']): Promise<any> {
  const { marketplaceId } = await resolveAmazonCreds()
  return spApiRequest('GET', `${BASE}/${encodeURIComponent(productType)}`, {
    query: { marketplaceIds: marketplaceId, requirements, locale: localeFor(marketplaceId) },
  })
}

// No sellerId is sent, so a schema holds nothing seller-specific and serves every store on the same host.
const schemas = new Map<string, { schema: any; expiresAt: number }>()

export async function productTypeSchema(productType: string, requirements: AmazonListing['requirements']): Promise<any> {
  const creds = await resolveAmazonCreds()
  const key = `${spApiHostFor(creds)}|${creds.marketplaceId}|${productType}|${requirements}`
  const hit = schemas.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.schema
  const link = (await getDefinitionsProductType(productType, requirements))?.schema?.link?.resource
  if (!link) throw new Error('Amazon returned no schema link')
  // A pre-signed link: it takes no access token, which must not be sent there.
  const res = await fetch(link, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Product type schema download failed (${res.status})`)
  const schema = await res.json()
  schemas.set(key, { schema, expiresAt: Date.now() + TTL_MS })
  return schema
}

/** The variation themes a product type offers, without the ones Amazon has deprecated. */
export function themesFromSchema(schema: any): string[] | null {
  const name = schema?.properties?.variation_theme?.items?.properties?.name
  const values: unknown = name?.enum
  if (!Array.isArray(values)) return null
  const gone = new Set<string>(Array.isArray(name?.$lifecycle?.enumDeprecated) ? name.$lifecycle.enumDeprecated : [])
  return values.filter((v): v is string => typeof v === 'string' && !gone.has(v))
}

/** Themes for one product type; null when the schema can't be read (the converter then uses its defaults). */
export async function variationThemes(productType: string): Promise<string[] | null> {
  try {
    return themesFromSchema(await withTimeout(productTypeSchema(productType, 'LISTING')))
  } catch {
    return null
  }
}

// --- Reading the schema. Many requirements are conditional (if/then, allOf, anyOf). ---

/** undefined: the rule uses a keyword this does not judge. */
type Truth = boolean | undefined

const ANNOTATIONS = new Set(['$comment', '$defs', '$id', '$schema', 'title', 'description', 'examples', 'default', 'editable', 'hidden', 'selectors', 'then', 'else'])

const every = (r: Truth[]): Truth => (r.includes(false) ? false : r.includes(undefined) ? undefined : true)
const some = (r: Truth[]): Truth => (r.includes(true) ? true : r.includes(undefined) ? undefined : false)

// Only local references: "#/$defs/name".
function deref(ref: unknown, root: any): any {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined
  return ref.slice(2).split('/').reduce((node: any, part) => node?.[part], root)
}

function matches(rule: any, value: any, root: any): Truth {
  if (typeof rule === 'boolean') return rule
  if (!rule || typeof rule !== 'object') return undefined
  const list = Array.isArray(value)
  const obj = value !== null && typeof value === 'object' && !list
  const on = (r: any, v: any = value) => matches(r, v, root)
  const results = Object.entries<any>(rule).map(([key, arg]): Truth => {
    switch (key) {
      case '$ref':
        return on(deref(arg, root))
      case 'type':
        if (typeof arg !== 'string') return undefined
        return arg === 'object' ? obj : arg === 'array' ? list : arg === 'integer' ? Number.isInteger(value) : typeof value === arg
      case 'required':
        return !obj || arg.every((n: string) => value[n] !== undefined)
      case 'properties':
        return !obj || every(Object.entries<any>(arg).filter(([n]) => value[n] !== undefined).map(([n, r]) => on(r, value[n])))
      case 'items':
        return !list || every(value.map((v: any) => on(arg, v)))
      case 'contains':
        return !list || some(value.map((v: any) => on(arg, v)))
      case 'minItems':
        return !list || value.length >= arg
      case 'maxItems':
        return !list || value.length <= arg
      case 'enum':
        return arg.includes(value)
      case 'const':
        return value === arg
      case 'not': {
        const r = on(arg)
        return r === undefined ? undefined : !r
      }
      case 'allOf':
        return every(arg.map((r: any) => on(r)))
      case 'anyOf':
        return some(arg.map((r: any) => on(r)))
      case 'oneOf': {
        const r: Truth[] = arg.map((x: any) => on(x))
        const hits = r.filter(x => x === true).length
        return hits > 1 ? false : r.includes(undefined) ? undefined : hits === 1
      }
      case 'if': {
        const c = on(arg)
        return c === undefined ? undefined : on((c ? rule.then : rule.else) ?? true)
      }
      default:
        return ANNOTATIONS.has(key) ? true : undefined
    }
  })
  return every(results)
}

function collectMissing(rule: any, attributes: Record<string, unknown>, root: any, label: (name: string) => string, out: Set<string>): void {
  if (!rule || typeof rule !== 'object') return
  const into = (r: any, set = out) => collectMissing(r, attributes, root, label, set)
  if (rule.$ref) into(deref(rule.$ref, root))
  for (const name of rule.required ?? []) if (attributes[name] === undefined) out.add(label(name))
  for (const r of rule.allOf ?? []) into(r)
  if (rule.if !== undefined) {
    const c = matches(rule.if, attributes, root)
    if (c !== undefined) into(c ? rule.then : rule.else)
  }
  // Alternatives (a barcode or an exemption, say) are named together, and only when none applies.
  for (const choices of [rule.anyOf, rule.oneOf]) {
    if (!choices?.length || some(choices.map((c: any) => matches(c, attributes, root))) !== false) continue
    const options: string[] = choices.map((c: any) => {
      const set = new Set<string>()
      into(c, set)
      return [...set].join(' and ')
    })
    if (options.every(Boolean)) out.add([...new Set(options)].join(' or '))
  }
}

/** Top-level attributes the schema requires and `attributes` lacks. A condition it cannot judge is skipped,
 * so it can under-report but does not invent a requirement. */
export function missingRequiredAttributes(schema: any, attributes: Record<string, unknown>, label: (name: string) => string = n => n): string[] {
  const out = new Set<string>()
  collectMissing(schema, attributes, schema, label, out)
  return [...out]
}

// --- The note shown by a dry run ---

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Amazon did not answer in time')), TIMEOUT_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

// A 400 also covers other bad input, so it counts only when Amazon's message is about the product type.
function isUnknownType(err: any): boolean {
  if (err?.status === 404) return true
  return err?.status === 400 && /product ?type/i.test(String(err.message).replace(/^[\s\S]*?failed \(400\):/, ''))
}

/** Undefined when the search shows Amazon has the type after all. */
async function unknownTypeNote(productType: string, itemName: string): Promise<string | undefined> {
  const search = (by: { itemName?: string; keywords?: string }) => withTimeout(searchDefinitionsProductTypes(by)).catch(() => [] as ProductTypeSummary[])
  let found = await search({ itemName })
  if (!found.length) found = await search({ keywords: productType.toLowerCase().split('_').filter(w => w !== 'and').join(',') })
  if (found.some(t => t.name === productType)) return undefined
  const names = found.slice(0, 3).map(t => t.name)
  return `Amazon does not know product type ${productType}${names.length ? `. Matching types: ${names.join(', ')}` : ''}`
}

/** For one dry run or validation: gives a product's listings a note such as "Amazon requires: Brand Name".
 * Each product type is asked once, and a refused role or unreachable API stops the asking. */
export function requirementsAdvisor(): (listings: AmazonListing[], itemName: string) => Promise<string | undefined> {
  const asked = new Map<string, Promise<{ schema?: any; noSuchType?: boolean }>>()
  let off = false

  const ask = ({ productType, requirements }: AmazonListing) => {
    const key = `${productType}|${requirements}`
    let answer = asked.get(key)
    if (!answer) {
      answer = withTimeout(productTypeSchema(productType, requirements)).then(
        schema => ({ schema }),
        (err: any) => {
          if (![400, 404, 429].includes(err?.status)) off = true
          return { noSuchType: isUnknownType(err) }
        }
      )
      asked.set(key, answer)
    }
    return answer
  }

  return async (listings, itemName) => {
    try {
      const missing = new Set<string>()
      for (const l of listings) {
        if (off) break
        const { schema, noSuchType } = await ask(l)
        if (noSuchType) return await unknownTypeNote(l.productType, itemName)
        if (!schema) continue
        const title = (name: string) => schema.properties?.[name]?.title || name
        for (const m of missingRequiredAttributes(schema, l.attributes, title)) missing.add(m)
      }
      return missing.size ? `Amazon requires: ${[...missing].join(', ')}` : undefined
    } catch {
      return undefined
    }
  }
}
