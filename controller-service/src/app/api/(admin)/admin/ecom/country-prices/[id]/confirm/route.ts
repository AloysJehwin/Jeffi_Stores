import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { confirmDraft } from '@controller/lib/region/country-prices'
import { countryPricesGate } from '@controller/lib/region/country-prices-access'

export const dynamic = 'force-dynamic'

// The founder's yes to a country's draft (the founder only), with the country code typed again and the draft's updated_at
// as shown (a draft saved since answers 409): from then on new subscriptions there get these prices (once its currency is
// ticked and INTL_BILLING_ENABLED is on). Audited.
const Body = z.object({ confirm: z.string().trim().min(2).max(2), updatedAt: z.string().datetime({ offset: true }) })

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await countryPricesGate(request, 'write', { founder: true })
  if (caller instanceof Response) return caller
  const id = z.string().uuid().safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const result = await confirmDraft(id.data, parsed.data, caller.actor, request)
  if (result.ok) return NextResponse.json(result)
  const status = result.error === 'notFound' ? 404 : result.error === 'notDraft' || result.error === 'changed' ? 409 : 400
  return NextResponse.json(result, { status })
}
