import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { eraseThread } from '@controller/lib/outreach/mail/erase'
import { mailDetail } from '@controller/lib/outreach/mail/list'
import { BODY_MAX, FOLLOW_UPS_MAX, SUBJECT_MAX } from '@controller/lib/outreach/mail/model'
import { editDraft, MailsError } from '@controller/lib/outreach/mail/threads'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

const Id = z.string().uuid()
const EditSchema = z.object({
  mails: z.array(z.object({
    step: z.number().int().min(0).max(FOLLOW_UPS_MAX),
    subject: z.string().trim().min(1).max(SUBJECT_MAX),
    body: z.string().trim().min(1).max(BODY_MAX),
  })).min(1).max(FOLLOW_UPS_MAX + 1),
})

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

// GET → one business's mails with their words, what was checked before and what it answered.
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const id = Id.safeParse((await params).id)
  if (!id.success) return notFound()
  try {
    const mail = await mailDetail(id.data)
    return mail ? NextResponse.json(mail) : notFound()
  } catch (e) {
    return serverError(e)
  }
}

// PATCH { mails: [{ step, subject, body }] } → new words for a draft. 409 once it was released.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const id = Id.safeParse((await params).id)
  if (!id.success) return notFound()
  const parsed = EditSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    await editDraft(id.data, parsed.data.mails, admin.label)
    return NextResponse.json(await mailDetail(id.data))
  } catch (e) {
    if (e instanceof MailsError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    return serverError(e)
  }
}

// DELETE → everything we hold of this business: its mails, its entry on the shop list and its store previews. A no it gave stays.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const id = Id.safeParse((await params).id)
  if (!id.success) return notFound()
  try {
    return (await eraseThread(id.data, admin.label)) ? NextResponse.json({ deleted: true }) : notFound()
  } catch (e) {
    return serverError(e)
  }
}
