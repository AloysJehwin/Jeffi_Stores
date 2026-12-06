import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { importWorkflow } from '@controller/lib/outreach/workflows/portable'
import { failure, GraphSchema, SettingsSchema } from '../_shared'

export const dynamic = 'force-dynamic'

const File = z.object({
  format: z.literal('jeffi-workflow'),
  v: z.literal(1),
  workflow: z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullable().optional(),
    // Files from before 2026-12 carry an audience; it is ignored.
    audience: z.unknown().optional(),
    // errorWorkflow (a slug) is a file-only key; cleanSettings checks the rest again.
    settings: SettingsSchema.omit({ errorWorkflowId: true }).extend({ errorWorkflow: z.string().max(120).optional() }).optional(),
    graph: GraphSchema,
  }),
})

// POST an export file → { workflow, validation, unresolved } 201: a new draft with names resolved to this install's ids; `unresolved` lists the agents, lists and workflows with no match (left empty).
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = File.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await importWorkflow(parsed.data, admin), { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
