import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { templatesDown } from '@controller/lib/owner-support/refusal'
import { listTemplates, TemplatesUnavailable } from '@controller/lib/owner-support/templates'

export const dynamic = 'force-dynamic'

// The WhatsApp templates of one platform number (?number=ecom|team, default ecom) with their approval state.
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const number = request.nextUrl.searchParams.get('number') === 'team' ? 'team' : 'ecom'
  try {
    return NextResponse.json(await listTemplates(number))
  } catch (e) {
    if (e instanceof TemplatesUnavailable) return templatesDown()
    throw e
  }
}
