import { z } from 'zod'

// How a downloaded document's file is named (Site Controls › Numbers › Document names): one rule for all of them, and
// a rule of its own where a kind has one. Every download asks here, so a name is never put together by hand.

/** site_settings key. */
export const DOCUMENT_NAMES_KEY = 'document_names'

export const NAMED_DOCUMENTS = [
  'invoice', 'receipt', 'quotation', 'purchase_order', 'packing_slip', 'shipping_label', 'order_documents', 'item_labels', 'shelf_labels', 'brochure', 'list',
] as const
export type NamedDocument = (typeof NAMED_DOCUMENTS)[number]

export const NAME_PARTS = ['document', 'number', 'date', 'time', 'party', 'store'] as const
export type NamePart = (typeof NAME_PARTS)[number]

export const NAME_DATES = ['ymd', 'dmy', 'dmon'] as const
export type NameDate = (typeof NAME_DATES)[number]

export const DEFAULT_DOCUMENT_NAME = '{document}_{number}_{date}'
export const MAX_NAME_RULE = 120
const MAX_FILE_NAME = 150

/** What {document} says; a store that wants other words writes them into the kind's own rule. */
const WORDS: Record<NamedDocument, string> = {
  invoice: 'Invoice', receipt: 'Receipt', quotation: 'Quotation', purchase_order: 'Purchase-order', packing_slip: 'Packing-slip', shipping_label: 'Shipping-label',
  order_documents: 'Order-documents', item_labels: 'Labels', shelf_labels: 'Shelf-labels', brochure: 'Brochure', list: 'List',
}

export interface DocumentNames {
  /** The rule for every kind without its own. */
  all: string
  date: NameDate
  kinds: Partial<Record<NamedDocument, string>>
}
export const DEFAULT_DOCUMENT_NAMES: DocumentNames = { all: DEFAULT_DOCUMENT_NAME, date: 'ymd', kinds: {} }

export interface NameFacts {
  /** The record's number, or the period of a report; none for a set of many. */
  number?: string | null
  /** Customer or supplier. */
  party?: string | null
  store?: string | null
  /** A list's or brochure's own title, in place of the kind's word. */
  title?: string | null
  /** Always kept at the end, whatever the rule says: a cancelled invoice stays recognisable. */
  mark?: string | null
  at?: Date
  timeZone: string
}

export type NameProblem = 'empty' | 'tooLong' | 'unknownPart' | 'noPart'

/** What is wrong with a rule, or null. */
export function nameRuleProblem(rule: string): NameProblem | null {
  const r = rule.trim()
  if (!r) return 'empty'
  if (r.length > MAX_NAME_RULE) return 'tooLong'
  const parts = [...r.matchAll(/\{([^{}]*)\}/g)].map(m => m[1])
  if (parts.some(p => !(NAME_PARTS as readonly string[]).includes(p)) || /[{}]/.test(r.replace(/\{[^{}]*\}/g, ''))) return 'unknownPart'
  return parts.length ? null : 'noPart'
}

const Rule = z.string().max(400).transform(s => s.trim()).superRefine((s, ctx) => {
  const problem = nameRuleProblem(s)
  if (problem) ctx.addIssue({ code: 'custom', message: problem })
})
/** PUT /api/admin/settings/document-names: the whole setting. */
export const SaveDocumentNames = z.object({ all: Rule, date: z.enum(NAME_DATES), kinds: z.partialRecord(z.enum(NAMED_DOCUMENTS), Rule) })

export function parseDocumentNames(raw: string | null | undefined): DocumentNames {
  if (!raw) return DEFAULT_DOCUMENT_NAMES
  try {
    const r = SaveDocumentNames.safeParse(JSON.parse(raw))
    return r.success ? r.data : DEFAULT_DOCUMENT_NAMES
  } catch {
    return DEFAULT_DOCUMENT_NAMES
  }
}

/** The setting of the store the connection belongs to; a download never fails over its name. */
export async function readDocumentNames(db: { query(text: string, params?: unknown[]): Promise<{ rows: any[] }> }): Promise<DocumentNames> {
  try {
    const r = await db.query(`SELECT value FROM site_settings WHERE key = $1`, [DOCUMENT_NAMES_KEY])
    return parseDocumentNames(r.rows[0]?.value)
  } catch {
    return DEFAULT_DOCUMENT_NAMES
  }
}

export const ruleOf = (names: DocumentNames, kind: NamedDocument): string => names.kinds[kind] ?? names.all

// Signs no file system or header takes. A value's spaces become hyphens, so the rule's own spaces stay readable.
const clean = (s: string) => s.normalize('NFC').replace(/[\u0000-\u001f\u007f"*/:<>?\\|]+/g, '-')
const SEPARATOR = /[\s._-]/

/** Takes the signs off the end of a text (and off its start): a walk, since a pattern tied to the end goes quadratic on long runs. */
function strip(s: string, sign: RegExp, start = true): string {
  let from = 0
  let to = s.length
  while (start && from < to && sign.test(s[from])) from++
  while (to > from && sign.test(s[to - 1])) to--
  return s.slice(from, to)
}

const value = (s: string | null | undefined) => strip(clean((s ?? '').trim()).replace(/\s+/g, '-').replace(/-{2,}/g, '-'), /[-.]/)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function clock(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  return Object.fromEntries(parts.map(p => [p.type, p.value])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>
}

function dateText({ year, month, day }: ReturnType<typeof clock>, style: NameDate): string {
  if (style === 'dmy') return `${day}-${month}-${year}`
  return style === 'dmon' ? `${day}-${MONTHS[Number(month) - 1]}-${year}` : `${year}-${month}-${day}`
}

/** The file's name by the store's rule. A part without a value goes, together with the separator before it. */
export function documentFileName(names: DocumentNames, kind: NamedDocument, facts: NameFacts, ext: string): string {
  const now = clock(facts.at ?? new Date(), facts.timeZone)
  const values: Record<NamePart, string> = {
    document: value(facts.title).slice(0, 80) || WORDS[kind],
    number: value(facts.number).slice(0, 80),
    date: dateText(now, names.date),
    time: `${now.hour}-${now.minute}`,
    party: value(facts.party).slice(0, 60),
    store: value(facts.store).slice(0, 60),
  }
  let out = ''
  let gap = ''
  for (const [, part, text] of ruleOf(names, kind).matchAll(/\{([^{}]*)\}|([^{}]+)/g)) {
    if (text !== undefined) gap += clean(text)
    else if (values[part as NamePart]) {
      out += (out || /[^\s._-]/.test(gap) ? gap : '') + values[part as NamePart]
      gap = ''
    } else gap = strip(gap, SEPARATOR, false)
  }
  if (/[^\s._-]/.test(gap)) out += gap
  const mark = value(facts.mark)
  const name = strip(out, SEPARATOR).slice(0, MAX_FILE_NAME - mark.length) || WORDS[kind]
  return `${name}${mark ? `-${mark}` : ''}.${ext.replace(/^\./, '')}`
}

/** The response header. Letters outside ASCII travel in `filename*`; `filename` keeps a plain copy for old readers. */
export function contentDisposition(fileName: string, inline = false): string {
  const safe = clean(fileName)
  const plain = safe.replace(/[^\x20-\x7e]+/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${plain}"${plain === safe ? '' : `; filename*=UTF-8''${encodeURIComponent(safe).replace(/['()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`}`
}

/** The name a download's response carries, for `<a download>`. */
export function fileNameFrom(res: { headers?: { get(name: string): string | null } }, fallback: string): string {
  const header = res.headers?.get('content-disposition') ?? ''
  const wide = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1]
  try {
    if (wide) return decodeURIComponent(wide)
  } catch {
    // Not decodable: the plain one.
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? fallback
}
