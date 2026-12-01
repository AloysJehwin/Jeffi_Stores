import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat, agentRef } from '@/lib/support/http'
import { addNote, listNotes } from '@/lib/support/inbox/notes'

export const dynamic = 'force-dynamic'

const schema = z.object({ body: z.string().trim().min(1).max(4000) })

// Internal notes: staff only, never sent to the customer.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:read')
    if (ctx instanceof NextResponse) return ctx
    return NextResponse.json({ notes: await listNotes(sessionId) })
  } catch (err) {
    console.error('[support] notes GET', err)
    return NextResponse.json({ error: 'Could not load the notes' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const agent = await agentRef(ctx.admin)
    return NextResponse.json({ note: await addNote(sessionId, agent, parsed.data.body) })
  } catch (err) {
    console.error('[support] notes POST', err)
    return NextResponse.json({ error: 'Could not save the note' }, { status: 500 })
  }
}
