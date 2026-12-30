import { gunzipSync } from 'zlib'
import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { DocumentPendingError } from '@/lib/marketplace/adapter'
import type { PacketDimensions, PickupSlot } from '@/lib/marketplace/fulfilment-contract'
import { spApiRequest } from './client'

// Easy Ship 2022-03-23 (Amazon's courier, India): pickup slots, scheduling, and the shipping label.
// The label comes from a POST_EASYSHIP_DOCUMENTS feed whose result names a report holding the PDF.

const DEFAULT_PACKET: PacketDimensions = { weightGrams: 500, lengthCm: 20, breadthCm: 15, heightCm: 5 }
const MIN_WEIGHT_GRAMS = 11
const POLLS = 6
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const ts = (v: unknown) => {
  const t = v ? Date.parse(String(v)) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

function easyShipPackage(p?: Partial<PacketDimensions>) {
  const d = { ...DEFAULT_PACKET, ...Object.fromEntries(Object.entries(p ?? {}).filter(([, v]) => Number(v) > 0)) }
  return {
    packageDimensions: { length: d.lengthCm, width: d.breadthCm, height: d.heightCm, unit: 'cm' },
    packageWeight: { value: Math.max(MIN_WEIGHT_GRAMS, d.weightGrams), unit: 'grams' },
  }
}

export interface EasyShipSlot extends PickupSlot {
  /** The slot as Amazon sent it, passed back when scheduling. */
  raw: { slotId: string; startTime?: string; endTime?: string; handoverMethod?: string }
}

export async function listSlots(amazonOrderId: string, packet?: Partial<PacketDimensions>): Promise<EasyShipSlot[]> {
  const creds = await resolveAmazonCreds()
  const res = await spApiRequest('POST', '/easyShip/2022-03-23/timeSlot', { body: { marketplaceId: creds.marketplaceId, amazonOrderId, ...easyShipPackage(packet) } })
  return ((res?.timeSlots ?? []) as any[])
    .map(s => ({
      id: String(s.slotId ?? ''),
      start: ts(s.startTime) ?? '',
      end: ts(s.endTime) ?? '',
      raw: { slotId: String(s.slotId ?? ''), startTime: s.startTime, endTime: s.endTime, handoverMethod: s.handoverMethod },
    }))
    .filter(s => s.id && s.start)
}

export async function schedulePickup(amazonOrderId: string, slot: EasyShipSlot) {
  const creds = await resolveAmazonCreds()
  const res = await spApiRequest('POST', '/easyShip/2022-03-23/package', {
    body: { amazonOrderId, marketplaceId: creds.marketplaceId, packageDetails: { packageTimeSlot: slot.raw } },
  })
  return {
    packageId: res?.scheduledPackageId?.packageId ? String(res.scheduledPackageId.packageId) : null,
    trackingId: res?.trackingDetails?.trackingId ? String(res.trackingDetails.trackingId) : null,
    start: ts(res?.packageTimeSlot?.startTime) ?? slot.start,
    end: ts(res?.packageTimeSlot?.endTime) ?? slot.end,
    raw: res,
  }
}

const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function labelFeed(sellerId: string, amazonOrderId: string): string {
  return `<?xml version="1.0" encoding="utf-8" ?>
<AmazonEnvelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="amzn-envelope.xsd">
  <Header><DocumentVersion>1.01</DocumentVersion><MerchantIdentifier>${xml(sellerId)}</MerchantIdentifier></Header>
  <MessageType>EasyShipDocument</MessageType>
  <Message><MessageID>1</MessageID><EasyShipDocument>
    <AmazonOrderID>${xml(amazonOrderId)}</AmazonOrderID>
    <DocumentType>ShippingLabel</DocumentType><DocumentType>Invoice</DocumentType><DocumentType>Warranty</DocumentType>
  </EasyShipDocument></Message>
</AmazonEnvelope>`
}

async function submitLabelFeed(amazonOrderId: string): Promise<string> {
  const creds = await resolveAmazonCreds()
  const contentType = 'text/xml; charset=UTF-8'
  const doc = await spApiRequest('POST', '/feeds/2021-06-30/documents', { body: { contentType } })
  if (!doc?.url || !doc.feedDocumentId) throw new Error('Amazon returned no upload link for the label request.')
  const up = await fetch(doc.url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: labelFeed(creds.sellerId, amazonOrderId) })
  if (!up.ok) throw new Error(`Label request upload failed (${up.status})`)
  const feed = await spApiRequest('POST', '/feeds/2021-06-30/feeds', {
    body: { feedType: 'POST_EASYSHIP_DOCUMENTS', marketplaceIds: [creds.marketplaceId], inputFeedDocumentId: doc.feedDocumentId },
  })
  if (!feed?.feedId) throw new Error('Amazon returned no feed id for the label.')
  return String(feed.feedId)
}

/** Waits for a feed or report; null while Amazon is still working. */
async function waitDone(path: string): Promise<any | null> {
  for (let i = 0; i < POLLS; i++) {
    const r = await spApiRequest('GET', path)
    if (r?.processingStatus === 'DONE') return r
    if (r?.processingStatus === 'CANCELLED' || r?.processingStatus === 'FATAL') throw new Error(`Amazon could not prepare the label (${r.processingStatus}).`)
    await sleep(3000)
  }
  return null
}

async function download(path: string): Promise<Buffer> {
  const doc = await spApiRequest('GET', path)
  if (!doc?.url) throw new Error('Amazon returned no label link.')
  const res = await fetch(doc.url)
  if (!res.ok) throw new Error(`Label download failed (${res.status})`)
  const buf = Buffer.from(await res.arrayBuffer())
  return doc.compressionAlgorithm === 'GZIP' ? gunzipSync(buf) : buf
}

const pending = (ref: string) => new DocumentPendingError(ref, 'Amazon is still preparing the label; try again in a minute.')

/** The label PDF of a scheduled order. `ref` (`feed:<id>` or `report:<id>`) resumes an earlier try. */
export async function easyShipLabel(amazonOrderId: string, ref?: string): Promise<Buffer> {
  let reportId = ref && !ref.startsWith('feed:') ? ref.replace(/^report:/, '') : undefined
  if (!reportId) {
    const feedId = ref?.startsWith('feed:') ? ref.slice(5) : await submitLabelFeed(amazonOrderId)
    const feed = await waitDone(`/feeds/2021-06-30/feeds/${encodeURIComponent(feedId)}`)
    if (!feed) throw pending(`feed:${feedId}`)
    if (!feed.resultFeedDocumentId) throw new Error('Amazon returned no result for the label request.')
    const result = (await download(`/feeds/2021-06-30/documents/${encodeURIComponent(feed.resultFeedDocumentId)}`)).toString('utf8')
    reportId = result.match(/<DocumentReportReferenceID>\s*([^<\s]+)/)?.[1]
    if (!reportId) {
      const why = result.match(/<ResultDescription>([^<]+)/)?.[1]
      throw new Error(`Amazon refused the label request${why ? `: ${why.slice(0, 200)}` : '.'}`)
    }
  }
  const report = await waitDone(`/reports/2021-06-30/reports/${encodeURIComponent(reportId)}`)
  if (!report?.reportDocumentId) throw pending(`report:${reportId}`)
  return download(`/reports/2021-06-30/documents/${encodeURIComponent(report.reportDocumentId)}`)
}
