import { NextResponse } from 'next/server'
import { z } from 'zod'
import { serverError } from '@controller/lib/outreach/guard'
import { EDGE_KINDS, NODE_ON_ERROR } from '@controller/lib/outreach/workflows/types'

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
  settings: z
    .object({
      retry: z.object({ maxAttempts: z.number().int().min(2).max(10), delaySeconds: z.number().int().min(1).max(86400), backoff: z.enum(['fixed', 'exponential']) }).optional(),
      timeoutSeconds: z.number().int().min(1).max(600).optional(),
      maxBlockedMinutes: z.number().int().min(1).max(43200).optional(),
      onError: z.enum(NODE_ON_ERROR).optional(),
      // Items engine (n8n node settings).
      alwaysOutputData: z.boolean().optional(),
      executeOnce: z.boolean().optional(),
      notes: z.string().max(2000).optional(),
    })
    .optional(),
  disabled: z.boolean().optional(),
  pinned: z.object({ port: z.string().max(40), output: z.record(z.string(), z.unknown()), runId: z.string().max(40).optional(), pinnedAt: z.string().max(40).optional() }).optional(),
})
// zod drops keys it doesn't list: a sub-node edge without its kind would turn into a main edge on save.
const Edge = z.object({ id: z.string().min(1).max(128), from: z.string().min(1).max(64), fromPort: z.string().min(1).max(64), to: z.string().min(1).max(64), toPort: z.string().min(1).max(64).optional(), kind: z.enum(EDGE_KINDS).optional() })
// Sticky notes and builders are checked by the store.
export const GraphSchema = z.object({
  // 'items': the n8n-style engine; pinData its pinned test output per node (the store bounds it).
  engine: z.literal('items').optional(),
  pinData: z.record(z.string().max(64), z.array(z.record(z.string(), z.unknown())).max(1000)).optional(),
  nodes: z.array(Node).max(200),
  edges: z.array(Edge).max(600),
  notes: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
  groups: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
})

const nullable = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional()
// Every key optional; null clears it.
export const SettingsSchema = z.object({
  retentionDays: nullable(z.number().int().min(1).max(3650)),
  errorWorkflowId: nullable(z.string().regex(UUID, 'Invalid workflow id')),
  alertOnFailure: nullable(z.boolean()),
  maxConcurrentRuns: nullable(z.number().int().min(1).max(10000)),
  maxRunsPerHour: nullable(z.number().int().min(1).max(100000)),
  runTimeoutMinutes: nullable(z.number().int().min(1).max(43200)),
  testNumbers: nullable(z.array(z.string().max(30)).max(20)),
  variables: nullable(
    z
      .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, 'Invalid variable name'), z.string().max(2000))
      .refine(v => Object.keys(v).length <= 50, 'At most 50 variables')
  ),
})
