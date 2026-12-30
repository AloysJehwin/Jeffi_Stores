import { asJson, ask, EnquiryCallError, saidWithout } from './call'
import { isRow } from './parse'

// TradeIndia's "My Inquiry API". It has no public description: the address, the parameters and the shape of the answer come
// from the seller portal as others show it and from published connectors, so it is read loosely.

const URL_ = 'https://www.tradeindia.com/utils/my_inquiry.html'

export const TRADEINDIA_GAP_MS = 14 * 60_000
export const TRADEINDIA_PAUSE_MS = 30 * 60_000
export const TRADEINDIA_PAGE = 100
/** How far back the first reading goes. How far their side allows is not known. */
export const TRADEINDIA_DAYS = 30

export interface TradeindiaKeys {
  userid: string
  profile_id: string
  key: string
}

/** One page of one Indian calendar day. */
export async function tradeindiaLeads(keys: TradeindiaKeys, day: string, page: number): Promise<Record<string, unknown>[]> {
  const q = new URLSearchParams({ userid: keys.userid, profile_id: keys.profile_id, key: keys.key, from_date: day, to_date: day, limit: String(TRADEINDIA_PAGE), page_no: String(page) })
  const { status, text } = await ask('tradeindia', `${URL_}?${q}`)
  const body = asJson(text)
  const said = isRow(body) ? saidWithout(body.message ?? body.msg ?? body.error, [keys.key]) : null
  // 429 is their answer to a missing parameter, too.
  if (said && /required parameter/i.test(said)) throw new EnquiryCallError('missing', said)
  if (status === 429) throw new EnquiryCallError('too_often', said)
  if (status === 401 || status === 403) throw new EnquiryCallError('key', said)
  if (status >= 500) throw new EnquiryCallError('down', said)
  if (status < 200 || status >= 300) throw new EnquiryCallError(status < 400 ? 'answer' : 'refused', said)
  if (Array.isArray(body)) return body.filter(isRow)
  // Nothing on that day: an empty answer or a short text ("no …").
  if (!text.trim() || (body === undefined && text.length < 200 && /^\W*no\b/i.test(text)) || /^no\b/i.test(said ?? '')) return []
  throw new EnquiryCallError(said ? 'refused' : 'answer', said)
}
