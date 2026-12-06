import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { archiveWorkflow, getWorkflow, updateDraft } from '@controller/lib/outreach/workflows/store'
import { failure, GraphSchema, SettingsSchema, UUID, type IdCtx } from '../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET → the workflow with its versions and the validation of its draft.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    const out = await getWorkflow(id)
    return out ? NextResponse.json(out) : NextResponse.json({ error: await controllerApi('workflowNotFound') }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}

const Patch = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    graph: GraphSchema.optional(),
    settings: SettingsSchema.optional(),
    /** The draft revision the caller edited; another current revision answers 409 { conflict }. */
    rev: z.number().int().min(0).optional(),
    /** Write over a newer revision ("keep mine"). */
    force: z.boolean().optional(),
  })
  .refine(v => Object.keys(v).some(k => k !== 'rev' && k !== 'force'), 'Nothing to update')

// PATCH { name?, description?, graph?, settings?, rev?, force? } (settings merge into the current ones, null clears a key) → the updated draft with its new draft_rev; a draft may be invalid, only publishing checks it. A stale rev is 409 { error, conflict: { rev, saved_by, saved_at } }.
export async function PATCH(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const parsed = Patch.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { rev, force, ...patch } = parsed.data
  try {
    return NextResponse.json(await updateDraft(id, patch, admin, { rev, force }))
  } catch (e) {
    const conflict = (e as { conflict?: unknown } | null)?.conflict
    if (conflict && e instanceof Error) return NextResponse.json({ error: e.message, conflict }, { status: 409 })
    return failure(e)
  }
}

// DELETE → archives the workflow.
export async function DELETE(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    await archiveWorkflow(id, admin)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return failure(e)
  }
}
