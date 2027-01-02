import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveTenantFromHost, runWithTenant, runAsPlatform, appFromHost, slugFromHost, queryOne, type TenantContext } from '@jeffi/tenancy'
import { contentDisposition, gtagHeadSnippet, PO_SHIPMENT_LIMITS } from '@jeffi/api-contracts'
import { page, storeTagId } from './page'
import { docText, documentLocale } from '../lib/doc-text'
import { getStoreRegion } from '../lib/store-region'
import { loadInvoice, invoicePdf, loadQuotation, quotationPdf, loadPurchaseOrder, purchaseOrderPdf } from './loaders'
import { loadAddonRows, withAddonLines } from '../lib/invoice-addons'
import InvoiceView from './views/InvoiceView'
import QuotationView from './views/QuotationView'
import { DOC_FIELDS_COUNT, getDocument, postCancel, postShipment, purchaseOrderPage, sameOrigin, shippingState } from './po-shipment-public'

type App = 'invoice' | 'quotation' | 'purchaseorder'
const APPS: App[] = ['invoice', 'quotation', 'purchaseorder']

// Host: invoice-{slug}.<root> (Traefik in prod) or x-forwarded-host (Next dev rewrite).
// invoice.<root> (no slug) is the platform store's own document host.
async function tenantFor(req: FastifyRequest): Promise<{ tenant: TenantContext | null; app: App } | null> {
  const fwd = req.headers['x-forwarded-host']
  const host = String((Array.isArray(fwd) ? fwd[0] : fwd) || req.headers.host || '')
  const app = appFromHost(host)
  if (!app || !APPS.includes(app as App)) return null
  const parsed = slugFromHost(host)
  if (!parsed.slug && !parsed.isCustomDomain) return { tenant: null, app: app as App }
  const tenant = await resolveTenantFromHost(host)
  return tenant ? { tenant, app: app as App } : null
}

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found', message: 'Not found' })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function load(app: App, token: string) {
  if (app === 'invoice') return loadInvoice(token)
  if (app === 'quotation') return loadQuotation(token)
  return loadPurchaseOrder(token)
}

export async function publicRoutes(app: FastifyInstance) {
  // /t/:app/:token lets the Next dev proxy (and tests) name the app explicitly; /:token relies on the host.
  const handle = (kind: 'html' | 'json' | 'pdf') => async (req: FastifyRequest<{ Params: { app?: string; token: string } }>, reply: FastifyReply) => {
    if (!UUID.test(req.params.token)) return notFound(reply)
    const t = await tenantFor(req)
    const docApp = (req.params.app as App | undefined) ?? t?.app
    if (!t || !docApp || !APPS.includes(docApp)) return notFound(reply)
    const scoped = <T,>(fn: () => Promise<T>) => (t.tenant ? runWithTenant(t.tenant, fn) : runAsPlatform(fn))
    return scoped(async () => {
      const data: any = await load(docApp, req.params.token)
      if (!data) return notFound(reply)
      if (kind === 'json') return data
      if (kind === 'pdf') {
        const { buffer, filename } = docApp === 'invoice' ? await invoicePdf(data) : docApp === 'quotation' ? await quotationPdf(data) : await purchaseOrderPdf(data)
        return reply.headers({ 'content-type': 'application/pdf', 'content-disposition': contentDisposition(filename), 'content-length': String(buffer.length) }).send(buffer)
      }
      if (docApp === 'purchaseorder') {
        const q = req.query as { edit?: string; saved?: string }
        const saved = ['added', 'changed', 'cancelled'].includes(String(q.saved)) ? (q.saved as 'added') : null
        const editId = q.edit && UUID.test(q.edit) ? q.edit : null
        return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(await purchaseOrderPage(data, await shippingState(data.po.id, { editId, saved })))
      }
      // The PDF link is built from the stored token, not the request's.
      const token = String((data.order ?? data.qt ?? data.po).view_token)
      // The page speaks the recipient's language, whoever opens the link.
      const text = await docText(documentLocale(data.order ?? data.qt ?? data.po ?? {}))
      // Amounts, days, tax lines and addresses follow the store's region, as its PDFs do.
      const region = await getStoreRegion()
      const el =
        docApp === 'invoice' ? <InvoiceView order={data.order} items={withAddonLines(data.items, await loadAddonRows(data.order.id))} settings={data.settings} token={token} text={text} region={region} />
        : <QuotationView qt={data.qt} items={data.items} settings={data.settings} token={token} text={text} region={region} />
      const number = data.order?.invoice_number ?? data.qt?.quote_number ?? ''
      const tagId = await storeTagId()
      const head = tagId ? gtagHeadSnippet(tagId, { contentGroup: 'documents', event: { name: 'view_document', params: { document_type: docApp } } }) : ''
      // i18n-keys: documents.page.title.*
      return reply.type('text/html; charset=utf-8').send(page(`${text.t(`page.title.${docApp}`)} ${number}`, renderToStaticMarkup(el), head, text.locale))
    })
  }
  // A purchase order's shipments, posted by its supplier from the page: the order is found by its token only.
  type ShipParams = { app?: string; token: string; sid?: string; did?: string }
  const shipping = (kind: 'save' | 'cancel' | 'doc') => async (req: FastifyRequest<{ Params: ShipParams }>, reply: FastifyReply) => {
    if (!UUID.test(req.params.token)) return notFound(reply)
    const t = await tenantFor(req)
    const docApp = (req.params.app as App | undefined) ?? t?.app
    if (!t || docApp !== 'purchaseorder') return notFound(reply)
    if (kind !== 'doc' && !sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' })
    const scoped = <T,>(fn: () => Promise<T>) => (t.tenant ? runWithTenant(t.tenant, fn) : runAsPlatform(fn))
    return scoped(async () => {
      const data = await loadPurchaseOrder(req.params.token)
      if (!data) return notFound(reply)
      if (kind === 'doc') return getDocument(reply, data, String(req.params.sid), String(req.params.did))
      if (kind === 'cancel') return postCancel(reply, data, String(req.params.sid))
      return postShipment(req, reply, data, req.params.sid ?? null)
    })
  }
  // Before any body is read: a known order behind a well-formed token, posted from its own page.
  const gate = async (req: FastifyRequest<{ Params: ShipParams }>, reply: FastifyReply) => {
    if (!UUID.test(req.params.token)) return notFound(reply)
    const t = await tenantFor(req)
    if (!t || ((req.params.app as App | undefined) ?? t.app) !== 'purchaseorder') return notFound(reply)
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' })
    const known = await (t.tenant ? runWithTenant(t.tenant, () => findOrder(req.params.token)) : runAsPlatform(() => findOrder(req.params.token)))
    if (!known) return notFound(reply)
  }
  // Forms post as multipart (papers) or plain fields; read as bytes here and parsed by the handler.
  app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: DOC_FIELDS_COUNT * PO_SHIPMENT_LIMITS.docBytes + 1_000_000 }, (_req, body, done) => done(null, body))
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 200_000 }, (_req, body, done) => done(null, body))
  const writes = { onRequest: gate, config: { rateLimit: { max: 30, timeWindow: '1 minute', hook: 'onRequest' as const } } }

  for (const prefix of ['/t/:app', '']) {
    app.post(`${prefix}/:token/shipments`, writes, shipping('save'))
    app.post(`${prefix}/:token/shipments/:sid`, writes, shipping('save'))
    app.post(`${prefix}/:token/shipments/:sid/cancel`, writes, shipping('cancel'))
    app.get(`${prefix}/:token/shipments/:sid/documents/:did`, shipping('doc'))
    app.get(`${prefix}/:token`, handle('html'))
    app.get(`${prefix}/:token/json`, handle('json'))
    app.get(`${prefix}/:token/pdf`, handle('pdf'))
  }
}

const findOrder = (token: string) => queryOne<{ id: string }>(`SELECT id FROM purchase_orders WHERE view_token = $1`, [token])
