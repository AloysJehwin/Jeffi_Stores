import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { listAgents } from '@/lib/support/inbox/assign'

export const dynamic = 'force-dynamic'

// Team members a chat can be assigned to.
export async function GET(request: NextRequest) {
  try {
    const admin = await adminFor(request, 'customers:read')
    if (admin instanceof NextResponse) return admin
    return NextResponse.json({ agents: await listAgents() })
  } catch (err) {
    console.error('[support] agents GET', err)
    return NextResponse.json({ error: 'Could not load the team' }, { status: 500 })
  }
}
