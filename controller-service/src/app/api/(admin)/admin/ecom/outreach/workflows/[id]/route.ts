import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { archiveWorkflow, getWorkflow, updateDraft } from '@controller/lib/outreach/workflows/store'
import { AudienceSchema, failure, GraphSchema, SettingsSchema, UUID, type IdCtx } from '../_shared'

export const dynamic = 'force-dynamic'

// GET → the workflow with its versions and the validation of its draft.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    const out = await getWorkflow(id)
    return out ? NextResponse.json(out) : NextResponse.json({ error: 'Workflow not found' }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}

const Patch = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    audience: AudienceSchema.optional(),
    graph: GraphSchema.optional(),
    settings: SettingsSchema.optional(),
  })
  .refine(v => Object.keys(v).length > 0, 'Nothing to update')

// PATCH { name?, description?, audience?, graph?, settings? } (settings merge into the current ones, null clears a key) → the updated draft; a draft may be invalid, only publishing checks it.
export async function PATCH(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  const parsed = Patch.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await updateDraft(id, parsed.data, admin))
  } catch (e) {
    return failure(e)
  }
}

// DELETE → archives the workflow.
export async function DELETE(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    await archiveWorkflow(id, admin)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return failure(e)
  }
}
