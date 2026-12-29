import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { discardDraft } from '@controller/lib/region/country-prices'
import { countryPricesGate } from '@controller/lib/region/country-prices-access'

export const dynamic = 'force-dynamic'

// Throw a country's draft away. A confirmed version is never deleted: it is the history, and stores may pay it.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await countryPricesGate(request, 'write')
  if (caller instanceof Response) return caller
  const id = z.string().uuid().safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  return (await discardDraft(id.data, caller.actor, request)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'notDraft' }, { status: 409 })
}
