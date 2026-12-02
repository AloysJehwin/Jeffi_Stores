import { NextResponse } from 'next/server'
import { z } from 'zod'
import { serverError } from '@controller/lib/outreach/guard'

export const UUID = /^[0-9a-f-]{36}$/i
export type IdCtx = { params: Promise<{ id: string }> }

/** The engine's own errors carry an HTTP status; anything else is a 500. */
export function failure(e: unknown) {
  const status = (e as { status?: unknown } | null)?.status
  if (typeof status === 'number' && status >= 400 && status < 600 && e instanceof Error) {
    const issues = (e as { issues?: unknown; validation?: unknown }).issues ?? (e as { validation?: unknown }).validation
    return NextResponse.json({ error: e.message, ...(issues ? { issues } : {}) }, { status })
  }
  return serverError(e)
}

const Node = z.object({
  id: z.string().min(1).max(64),
  type: z.string().min(1).max(64),
  label: z.string().max(120).optional(),
  config: z.record(z.string(), z.unknown()),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
})
const Edge = z.object({ id: z.string().min(1).max(128), from: z.string().min(1).max(64), fromPort: z.string().min(1).max(64), to: z.string().min(1).max(64) })
export const GraphSchema = z.object({ nodes: z.array(Node).max(200), edges: z.array(Edge).max(600) })
export const AudienceSchema = z.enum(['lead', 'shopper', 'owner'])
