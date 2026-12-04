import { z } from 'zod'
import { RUN_SOURCES, RUN_STATUSES } from '@controller/lib/outreach/workflows/types'
import type { RunSearchFilters } from '@controller/lib/outreach/workflows/runs'
import { UUID } from '../_shared'

const uuid = z.string().regex(UUID, 'Invalid id')
const flag = z.enum(['1', '0'])

/** The run filters as they come in a query string (and in a bulk body's `filters`). `meta.<key>=<value>` is read apart. */
export const RunFilterShape = {
  workflowId: uuid.optional(),
  executionId: uuid.optional(),
  status: z.enum(RUN_STATUSES).optional(),
  source: z.enum(RUN_SOURCES).optional(),
  test: flag.optional(),
  dry: flag.optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  node: z.string().max(64).optional(),
  failedNode: z.string().max(64).optional(),
  errorCode: z.string().max(200).optional(),
  error: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(30).optional(),
}
export const RunFilters = z.object(RunFilterShape)

/** Parsed filters plus the first `meta.<key>` entry of the raw params to the search filters. */
export function toRunFilters(parsed: z.infer<typeof RunFilters>, raw: Record<string, string> = {}): RunSearchFilters {
  const { test, dry, ...rest } = parsed
  const out: RunSearchFilters = { ...rest, ...(test ? { test: test === '1' } : {}), ...(dry ? { dry: dry === '1' } : {}) }
  const meta = Object.keys(raw).find(k => k.startsWith('meta.') && k.length > 5 && k.length <= 45)
  if (meta) {
    out.metaKey = meta.slice(5)
    out.metaValue = String(raw[meta]).slice(0, 200)
  }
  return out
}
