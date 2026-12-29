import { readSetting } from '@/lib/google-ads/notify'
import type { ListingTaskResult } from './adapter'
import { endpointUrl, type ResolvedEndpoints } from './endpoints'
import type { MarketplaceRequest } from './http'
import { findKey, str } from './myntra-push'
import { logMyntraReply, multipart, objectsWith } from './myntra-raw'
import { cellText, normHeader, readSheet } from './sheet'

// V4 catalogue upload (https://documenter.getpostman.com/view/34879541/2sA3kbhJoc): Myntra takes the
// filled category sheet itself, answers with a task, and its curation reports each article's outcome.

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** Style status codes: P passed; these three are the rejections. */
const PASSED = 'P'
const REJECTED = 'QCR,CR,DR'

type Call = (req: MarketplaceRequest) => Promise<any>
type Send = (req: MarketplaceRequest) => Promise<Response>

/** Where an upload keeps which of our SKUs sit under each of the sheet's article numbers. */
export const myntraArticlesKey = (taskId: string) => `myntra_sheet_${taskId}`

export async function uploadMyntraSheet(call: Call, ep: ResolvedEndpoints, partnerEmail: string, file: { name: string; data: Buffer }): Promise<{ taskId: string }> {
  if (!partnerEmail) throw new Error('Add the partner email to the Myntra connection first: Myntra needs it with every sheet.')
  const body = await call({
    url: endpointUrl(ep, 'listings', { email: partnerEmail }),
    method: 'POST',
    ...multipart({}, { field: 'file', name: file.name, type: XLSX_TYPE, data: file.data }),
    // Sending a sheet twice would make two submissions.
    retry: { delays: [] },
    timeoutMs: 100_000,
  })
  // Errors listed here mean nothing was submitted, whatever the status says.
  const errors = findKey(body, 'sheetValidatorErrorEntries')
  if (Array.isArray(errors) && errors.length) {
    const why = errors.slice(0, 8).map(e => [str(e?.errorInfo), str(e?.errorMessage)].filter(Boolean).join(': ')).join('; ')
    throw new Error(`Myntra did not accept the sheet (${errors.length} problem(s)): ${why}`.slice(0, 900))
  }
  const taskId = str(objectsWith(body, 'taskId')[0]?.taskId)
  if (!taskId) {
    logMyntraReply('sheet upload', 'sheetValidatorSuccessEntry.taskId', body)
    throw new Error(`Myntra: ${str(findKey(body, 'statusMessage')) ?? 'no task id came back'}. Check the Partner Portal before sending the sheet again.`)
  }
  return { taskId }
}

interface Styled {
  article: string
  issues: string[]
}

async function exported(send: Send, ep: ResolvedEndpoints, taskId: string, filter: string): Promise<Styled[]> {
  const res = await send({ url: endpointUrl(ep, 'listingStatus', { taskId, filter }), method: 'POST', headers: { Accept: 'text/csv, application/json' } })
  if (res.status === 204) return []
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) return []
  if ((res.headers.get('content-type') ?? '').includes('json')) {
    logMyntraReply('style status export', 'a CSV file', buf.toString('utf8'))
    return []
  }
  const sheet = readSheet(buf)
  const article = sheet.headers.find(h => normHeader(h) === 'vendorarticlenumber')
  if (!article) {
    logMyntraReply('style status export columns', 'a VendorArticleNumber column', sheet.headers.join(' | '))
    return []
  }
  const notes = sheet.headers.filter(h => ['comments', 'manualfeedback'].includes(normHeader(h)))
  return sheet.rows.flatMap(r => {
    const a = cellText(r[article])
    return a ? [{ article: a, issues: notes.map(h => cellText(r[h])).filter((x): x is string => !!x) }] : []
  })
}

export async function myntraListingTask(read: Call, send: Send, ep: ResolvedEndpoints, taskId: string): Promise<ListingTaskResult> {
  const task = await read({ url: endpointUrl(ep, 'listingTask', { taskId }) })
  const info = objectsWith(task, 'productsCount')[0]
  if (!info) logMyntraReply('listing task', 'data[] with productsCount and curationPendingProductsCount', task)
  const passed = await exported(send, ep, taskId, PASSED)
  const rejected = await exported(send, ep, taskId, REJECTED)
  let articles: Record<string, string[]> = {}
  try {
    articles = JSON.parse((await readSetting(myntraArticlesKey(taskId))) ?? '{}')
  } catch {}
  const rows = [...passed.map(s => ({ ...s, ok: true })), ...rejected.map(s => ({ ...s, ok: false }))].flatMap(s =>
    (articles[s.article.toLowerCase()] ?? [s.article]).map(sku => ({
      sku,
      ok: s.ok,
      listingRef: s.article,
      issues: s.ok ? [] : s.issues.length ? s.issues : ['Myntra rejected this style.'],
    }))
  )
  const pending = Number(info?.curationPendingProductsCount)
  const final = pending === 0 && rows.length > 0
  const status = !final ? 'processing' : !rejected.length ? 'done' : passed.length ? 'partial' : 'failed'
  return { taskId, status, rows, raw: task }
}
