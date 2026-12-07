import { NextRequest, NextResponse } from 'next/server'
import { handleInboundCall, parseInboundRequest } from '@controller/lib/outreach/inbound-calls'
import { verifyVoiceRequest } from '@controller/lib/outreach/voice-client'

export const dynamic = 'force-dynamic'

// voice-service → controller: a call came in. Service token, `service: "voice"`, bound to no call. Answers connect (with
// the new call id) once a workflow's call.answer took it, else reject with the line to say.
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  if (!verifyVoiceRequest(req, '')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const input = parseInboundRequest(await req.json().catch(() => null))
  if (!input) return NextResponse.json({ error: 'provider, providerCallId and from are required' }, { status: 400, headers: NO_STORE })
  try {
    return NextResponse.json(await handleInboundCall(input), { headers: NO_STORE })
  } catch (e) {
    console.error('[outreach] inbound call failed:', (e as Error)?.message)
    return NextResponse.json({ error: 'Inbound call unavailable' }, { status: 500, headers: NO_STORE })
  }
}
