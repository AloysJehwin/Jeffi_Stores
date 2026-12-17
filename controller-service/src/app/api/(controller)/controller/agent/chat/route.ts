import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { effectiveScopes } from '@/lib/controller-auth/roles'
import type { PageContext } from '@/lib/admin-agent/conversations'
import { cleanPageContext } from '@/lib/admin-agent/page-context'
import { runTurn, type Emit, type TurnContext } from '@/lib/admin-agent/turn'
import { CONTROLLER_KIT, controllerActor } from '@controller/lib/controller-agent/kit'
import { addUserMessage, startTurn } from '@controller/lib/controller-agent/conversations'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

interface IncomingMessage {
  conversationId?: string
  message: string
  pageContext?: PageContext
  /** Re-run of the last user message (UI retry): skip re-inserting it when it is already stored. */
  retry?: boolean
}

// Same request and SSE shapes as the store admin's /api/admin/agent/chat. The turn's AI calls bill to the flagship (the
// platform's own store): the controller host has no store tenant, so the gateway's billing falls through to it.
export async function POST(req: NextRequest) {
  const s = await requireController(req, 'overview:read')
  if (s instanceof NextResponse) return s

  const body = (await req.json().catch(() => ({}))) as IncomingMessage
  const userMessage = String(body.message || '').trim()
  if (!userMessage) return NextResponse.json({ error: 'message is required' }, { status: 400 })
  if (userMessage.length > 2000) return NextResponse.json({ error: 'message too long (max 2000)' }, { status: 400 })

  const pageContext = cleanPageContext(body.pageContext)
  const conversationId = await startTurn(s.userId, body.conversationId, userMessage, pageContext)
  if (!conversationId) return NextResponse.json({ error: 'This conversation belongs to someone else.' }, { status: 403 })
  await addUserMessage(s.userId, conversationId, userMessage, !!body.retry)

  const ctx: TurnContext = {
    admin: controllerActor(s, effectiveScopes(s)),
    conversationId,
    userMessage,
    pageContext,
    cookieHeader: '',
    channel: 'web',
    kit: CONTROLLER_KIT,
  }
  if (!(req.headers.get('accept') || '').includes('text/event-stream')) {
    const out = await runTurn(ctx, null, req.signal)
    return NextResponse.json(out.body, { status: out.status })
  }

  // SSE: progress events while the turn runs, then 'done' (the JSON body above) or 'error'.
  const encoder = new TextEncoder()
  const ac = new AbortController()
  req.signal?.addEventListener('abort', () => ac.abort())
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send: Emit = (event, data) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          /* client went away */
        }
      }
      send('meta', { conversationId })
      try {
        const out = await runTurn(ctx, send, ac.signal)
        send(out.status >= 400 ? 'error' : 'done', out.body)
      } catch (err: any) {
        send('error', { error: String(err?.message || 'Agent error') })
      } finally {
        try {
          controller.close()
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      ac.abort()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
