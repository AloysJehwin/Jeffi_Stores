// Monolith-originated calls with no admin session (checkout, webhooks, subscription cycles).
import { withTransaction } from '@jeffi/tenancy'
import { NextResponse, type NextRequest } from '../../next'
import { createDraftInvoice, assignInvoiceNumber, generateOrderInvoice } from '../../lib/invoice'
import { mailIfItWaited, unnumbered } from '../../lib/converted-invoice'
import { getStoreRegion } from '../../lib/store-region'

const idOf = async (ctx: { params: Promise<{ id: string }> }) => (await ctx.params).id

// These check no scope, so a token carrying an admin or a customer is refused.
const refusal = (req: NextRequest) =>
  req.claims?.adminId || req.claims?.userId ? NextResponse.json({ error: 'Forbidden' }, { status: 403 }) : null

export async function draft(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const refused = refusal(req)
  if (refused) return refused
  await createDraftInvoice(await idOf(ctx))
  return NextResponse.json({ ok: true })
}

export async function number(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const refused = refusal(req)
  if (refused) return refused
  const id = await idOf(ctx)
  // Read before the transaction: a read inside it takes a second pooled connection.
  const region = await getStoreRegion()
  const { now, r } = await withTransaction(async client => ({ now: await unnumbered(client, id), r: await assignInvoiceNumber(client, id, region) }))
  if (now) await mailIfItWaited(id)
  return NextResponse.json({ ok: true, invoice_number: r })
}

export async function generate(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const refused = refusal(req)
  if (refused) return refused
  const id = await idOf(ctx)
  const pdf = await generateOrderInvoice(id)
  // Nothing for one that had its number.
  if (!pdf) return new NextResponse(null, { status: 204 })
  await mailIfItWaited(id)
  return new NextResponse(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf', 'content-length': String(pdf.length) } })
}
