import { NextRequest, NextResponse } from 'next/server'
import { draftProposal } from '@controller/lib/region/country-prices'
import { countryPricesGate } from '@controller/lib/region/country-prices-access'

export const dynamic = 'force-dynamic'

// Drafts from the proposal (infra/shared/pricing PROPOSED_SETS) for the countries that have no prices yet. Nothing is in force
// before each is confirmed.
export async function POST(request: NextRequest) {
  const caller = await countryPricesGate(request, 'write')
  if (caller instanceof Response) return caller
  return NextResponse.json({ made: await draftProposal(caller.actor) })
}
