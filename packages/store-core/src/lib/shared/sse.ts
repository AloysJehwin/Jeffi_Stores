import type { NextRequest } from 'next/server'

/** Server-sent events: keepalives, cleanup on disconnect. */
export function sseStream(request: NextRequest, start: (send: (data: unknown) => void) => Promise<() => void>, opts: { onTick?: () => void; tickMs?: number } = {}): Response {
  const encoder = new TextEncoder()
  let closed = false
  let cleanup: (() => void) | null = null
  let keepalive: ReturnType<typeof setInterval> | null = null
  let tick: ReturnType<typeof setInterval> | null = null
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
        } catch {
          /* closed */
        }
      }
      const close = () => {
        if (closed) return
        closed = true
        if (keepalive) clearInterval(keepalive)
        if (tick) clearInterval(tick)
        cleanup?.()
        try {
          controller.close()
        } catch {
          /* already closed */
        }
      }
      request.signal.addEventListener('abort', close)
      cleanup = await start(send)
      keepalive = setInterval(() => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`))
        } catch {
          close()
        }
      }, 25_000)
      if (opts.onTick) tick = setInterval(opts.onTick, opts.tickMs ?? 20_000)
    },
    cancel() {
      closed = true
      if (keepalive) clearInterval(keepalive)
      if (tick) clearInterval(tick)
      cleanup?.()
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
