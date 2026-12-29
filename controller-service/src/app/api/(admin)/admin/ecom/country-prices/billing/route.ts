import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import { indiaDay, lutHolds } from '@jeffi/gst'
import { parseBody } from '@/lib/shared/validate'
import { issueHeldInvoices } from '@/lib/billing/platform-invoice'
import { saveBilledCurrencies, saveExportLut } from '@controller/lib/region/billing-settings'
import { countryPricesGate } from '@controller/lib/region/country-prices-access'

export const dynamic = 'force-dynamic'

// The founder's two billing settings (Console → Pricing → Countries): the currencies the platform's bills may be charged
// in (rupees always) and the letter of undertaking export invoices are issued under (an empty number stops them). Audited.
const Body = z
  .object({
    currencies: z.array(z.string().trim().length(3)).max(20).optional(),
    lut: z.object({ number: z.string().trim().max(32).regex(/^[A-Za-z0-9/-]*$/), year: z.string().regex(/^\d{4}-\d{2}$/) }).optional(),
  })
  .refine(b => b.currencies || b.lut, { message: 'Nothing to save' })

export async function PUT(request: NextRequest) {
  const caller = await countryPricesGate(request, 'write', { founder: true })
  if (caller instanceof Response) return caller
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { currencies, lut } = parsed.data
  const billed = currencies ? await saveBilledCurrencies(currencies, caller.actor, request) : undefined
  const letter = lut ? await saveExportLut(lut, caller.actor, request) : undefined
  // A letter that holds today sends the invoices held for want of one.
  if (letter && lutHolds(letter, indiaDay())) after(() => issueHeldInvoices().then(() => {}, e => console.error(`[platform-invoice] held invoices: ${e?.message}`)))
  return NextResponse.json({ ok: true, ...(billed ? { billed } : {}), ...(lut ? { lut: letter } : {}) })
}
