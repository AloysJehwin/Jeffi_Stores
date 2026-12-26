import { asJson, ask, EnquiryCallError, saidWithout } from './call'
import { indiamartTime, type IndiamartTimeStyle } from './ist'
import { isRow } from './parse'

// IndiaMART's pull (help.indiamart.com/knowledge-base/lms-crm-integration-v2): at most seven days a call, nothing older than
// 365 days, one call in five minutes. More than five in a minute block the key for a quarter of an hour.

const URL_ = 'https://mapi.indiamart.com/wservce/crm/crmListing/v2/'

export const INDIAMART_GAP_MS = 5 * 60_000 + 5_000
export const INDIAMART_PAUSE_MS = 15 * 60_000
// A little less than they allow, so that a slow clock never asks for too much.
export const INDIAMART_SPAN_MS = 7 * 86_400_000 - 60_000
export const INDIAMART_DAYS = 364

export interface IndiamartAnswer {
  rows: Record<string, unknown>[]
  /** They count more in the window than they sent. */
  cut: boolean
}

export async function indiamartLeads(key: string, from: Date, to: Date, style: IndiamartTimeStyle): Promise<IndiamartAnswer> {
  const q = new URLSearchParams({ glusr_crm_key: key, start_time: indiamartTime(from, style), end_time: indiamartTime(to, style) })
  const { status, text } = await ask('indiamart', `${URL_}?${q}`)
  const body = asJson(text)
  if (!isRow(body)) throw new EnquiryCallError(status >= 500 ? 'down' : status === 429 ? 'too_often' : status === 401 || status === 403 ? 'key' : 'answer')
  // The code stands in the answer; the HTTP status does not always say the same.
  const code = Number(body.CODE) || status
  const said = saidWithout(body.MESSAGE, [key])
  if (code === 204) return { rows: [], cut: false }
  if (code === 200) {
    const list = Array.isArray(body.RESPONSE) ? body.RESPONSE : isRow(body.RESPONSE) ? [body.RESPONSE] : []
    const rows = list.filter(isRow)
    return { rows, cut: Number(body.TOTAL_RECORDS) > rows.length }
  }
  if (code === 401 || code === 403) throw new EnquiryCallError('key', said)
  if (code === 429) throw new EnquiryCallError('too_often', said)
  if (code === 400) throw new EnquiryCallError('range', said)
  throw new EnquiryCallError(code >= 500 ? 'down' : 'refused', said)
}
