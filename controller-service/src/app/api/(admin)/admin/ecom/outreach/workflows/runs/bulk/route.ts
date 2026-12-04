import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { bulkRunAction, previewBulkRuns, type BulkRunAction } from '@controller/lib/outreach/workflows/runs'
import { failure } from '../../_shared'
import { RunFilters, toRunFilters } from '../_filters'

export const dynamic = 'force-dynamic'

const Body = z.object({
  /** The runs list's filters, as in its query string; `meta` is { key, value }. */
  filters: RunFilters.extend({ meta: z.object({ key: z.string().min(1).max(40), value: z.string().max(200) }).optional() }),
  action: z.discriminatedUnion('kind', [z.object({ kind: z.literal('rerun'), version: z.enum(['original', 'latest']).optional() }), z.object({ kind: z.literal('cancel') })]),
  /** false (default) only counts what would be touched, for the inline confirm. */
  confirm: z.boolean().optional(),
})

// POST { filters, action: { kind: 'rerun', version? } | { kind: 'cancel' }, confirm? } → { count, capped } to preview, or with confirm
// → { count, capped, done, failed[] }: re-runs matching runs from the node they failed at, or cancels open ones. At most 500 runs.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { filters: raw, action, confirm } = parsed.data
  const { meta, ...rest } = raw
  const filters = { ...toRunFilters(rest), ...(meta ? { metaKey: meta.key, metaValue: meta.value } : {}) }
  try {
    const a = action as BulkRunAction
    return NextResponse.json(confirm ? await bulkRunAction(filters, a, admin) : await previewBulkRuns(filters, a))
  } catch (e) {
    return failure(e)
  }
}
