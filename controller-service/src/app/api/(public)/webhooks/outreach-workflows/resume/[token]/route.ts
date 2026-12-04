import { NextRequest, NextResponse } from 'next/server'
import { MAX_BODY_BYTES, pickHeaders, readCappedBody, resumeByToken, TOKEN_PATTERN } from '@controller/lib/outreach/workflows/webhooks'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The resume URL of a wait.webhook node: the random token in the path is the credential, and it works once. POST a JSON body
// (or text): it becomes the node's output and the run goes on. The call goes through the event inbox. Once the run has
// resumed (or timed out) the token is gone: 410.

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!TOKEN_PATTERN.test(token)) return json({ error: 'Not found' }, 404)
  const raw = await readCappedBody(request)
  if (raw === null) return json({ error: `The body is over ${MAX_BODY_BYTES / 1024} KB` }, 413)
  let body: unknown = null
  if (raw.trim()) {
    try {
      body = JSON.parse(raw)
    } catch {
      body = raw
    }
  }
  try {
    const r = await resumeByToken(token, body, pickHeaders(request.headers))
    if (!r.found) return json({ error: 'This link has already been used or has expired' }, 410)
    // A run that was mid-advance keeps the call in the inbox, which delivers it within a minute.
    return r.resumed ? json({ ok: true, runId: r.runId }) : json({ accepted: true, runId: r.runId }, 202)
  } catch (e) {
    console.error('[workflow] resume failed:', (e as Error)?.message)
    return json({ error: 'Could not resume the run' }, 500)
  }
}
