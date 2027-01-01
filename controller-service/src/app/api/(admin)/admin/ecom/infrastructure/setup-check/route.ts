import { NextRequest, NextResponse } from 'next/server'
import { requireInfrastructure } from '@controller/lib/infrastructure/access'
import { runSetupChecks } from '@controller/lib/provisioning/setup-check'

export const dynamic = 'force-dynamic'

// Clouds & nodes → Provisioning: whether a new store could be set up now. Only reads and asks (an AWS dry run).
export async function POST(request: NextRequest) {
  const actor = await requireInfrastructure(request, 'write')
  if (actor instanceof NextResponse) return actor
  return NextResponse.json({ checks: await runSetupChecks() })
}
