import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { getContactDetail } from '@controller/lib/outreach/contacts'
import { recordEvent } from '@controller/lib/outreach/events'
import { addSuppression, restoreContact, RestoreRefusedError } from '@controller/lib/outreach/suppress'
import { ensureRun } from '@controller/lib/outreach/agent/runtime'
import * as runs from '@controller/lib/outreach/agent/runs'
import { liveJobOf } from '@controller/lib/outreach/agent/jobs'
import { transition, InvalidTransitionError, ContactNotFoundError, RESTORABLE } from '@controller/lib/outreach/state'
import { callContactNow, CallNowError } from '@controller/lib/outreach/worker'
import { EraseConfirmNeededError, eraseContact, EraseRefusedError } from '@controller/lib/outreach/erase'
import { DND_EVIDENCE, DndRefusedError, markDndChecked } from '@controller/lib/outreach/dnd-checked'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id)

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isId(id)) return NextResponse.json({ error: await controllerApi('invalidContactId') }, { status: 400 })
  try {
    const detail = await getContactDetail(id)
    if (!detail) return NextResponse.json({ error: await controllerApi('contactNotFound') }, { status: 404 })
    return NextResponse.json(detail)
  } catch (e) {
    return serverError(e)
  }
}

const Patch = z.object({
  action: z.enum(['suppress', 'requeue', 'restore', 'call_now', 'not_interested', 'handoff', 'resume', 'answered', 'dnd_checked']),
  note: z.string().trim().max(500).optional(),
  evidence: z.enum(DND_EVIDENCE).optional(),
})

// PATCH { action } → the manual moves only: suppress (and add to the suppression list), requeue (attempts reset), restore
// (a suppressed or opted-out contact comes back: off the suppression list and queued), mark not interested, and hand the
// lead to the team / resume the agent, answered (we answered what they asked on a call), call_now (ring the lead right
// away, under the dialler's compliance checks), and dnd_checked with evidence 'consent' | 'checked' (the number is cleared
// for advertising calls: the shop agreed, or the admin checked it; refused for a number on the DND list).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isId(id)) return NextResponse.json({ error: await controllerApi('invalidContactId') }, { status: 400 })
  const parsed = Patch.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { action, note, evidence } = parsed.data
  if (action === 'dnd_checked' && !evidence) return NextResponse.json({ error: 'evidence: say whether the shop agreed to a call or you checked the number' }, { status: 400 })
  try {
    const detail = await getContactDetail(id)
    if (!detail) return NextResponse.json({ error: await controllerApi('contactNotFound') }, { status: 404 })
    const { contact } = detail
    if (action === 'call_now') {
      await callContactNow(id, admin.label)
    } else if (action === 'dnd_checked') {
      await markDndChecked(contact.phone, evidence!, admin)
    } else if (action === 'answered') {
      await recordEvent(id, 'question_answered', { actor: admin.label, data: { note: note ?? null } })
    } else if (action === 'suppress') {
      await addSuppression(contact.phone, { reason: note ?? 'Suppressed by an admin', source: 'admin', actor: admin.label })
    } else if (action === 'restore' || (action === 'requeue' && (contact.opted_out_at || RESTORABLE.includes(contact.status)))) {
      // Requeue never lifts a suppression by itself; Restore does, on purpose.
      await restoreContact(contact, { actor: admin.label, note: note ?? null, lift: action === 'restore' })
    } else if (action === 'requeue') {
      if (contact.dnd_status === 'dnd') return NextResponse.json({ error: 'This number is on the DND registry, so it cannot be called' }, { status: 409 })
      await transition(contact, 'queued', { actor: admin.label, data: { note: note ?? null }, set: { attempts: 0, next_attempt_at: new Date() } })
    } else if (action === 'handoff') {
      // A shopper is only reached through a job: with no live job there is nothing to hand off.
      if (contact.kind === 'shopper' && !(await runs.getOpenRun(contact.id)) && !(await liveJobOf(contact.id))) {
        return NextResponse.json({ error: 'This customer has no live job to hand off' }, { status: 409 })
      }
      await ensureRun(contact)
      await runs.handOff({ contactId: id, reason: note ?? 'Handed off by an admin', channel: 'follow_up', actor: admin.label, now: new Date() })
    } else if (action === 'resume') {
      if (!(await runs.resume(id, admin.label, new Date()))) return NextResponse.json({ error: 'Nothing is handed off for this contact' }, { status: 409 })
    } else {
      await transition(contact, 'not_interested', { actor: admin.label, data: { note: note ?? null } })
    }
    return NextResponse.json((await getContactDetail(id)) ?? detail)
  } catch (e) {
    if (e instanceof InvalidTransitionError || e instanceof RestoreRefusedError || e instanceof DndRefusedError) return NextResponse.json({ error: e.message }, { status: 409 })
    if (e instanceof CallNowError) return NextResponse.json({ error: e.message }, { status: e.status })
    if (e instanceof ContactNotFoundError) return NextResponse.json({ error: await controllerApi('contactNotFound') }, { status: 404 })
    return serverError(e)
  }
}

// DELETE → deletes the contact's data: the contact, its calls, messages and timeline, and its Showcase on ecom (site,
// studio session, recordings and pictures). The ecom account and any suppression of the number stay. 409 while a call is
// live, or when the site is paid up or on a custom domain.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isId(id)) return NextResponse.json({ error: await controllerApi('invalidContactId') }, { status: 400 })
  try {
    // A test number's paid site held by another account: 409 with needsConfirm until the request carries ?otherAccount=1.
    const r = await eraseContact(id, admin.label, { otherAccount: req.nextUrl.searchParams.get('otherAccount') === '1' })
    if (!r) return NextResponse.json({ error: await controllerApi('contactNotFound') }, { status: 404 })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    if (e instanceof EraseConfirmNeededError) return NextResponse.json({ error: e.message, needsConfirm: true, paidUntil: e.paidUntil }, { status: 409 })
    if (e instanceof EraseRefusedError) return NextResponse.json({ error: e.message }, { status: 409 })
    return serverError(e)
  }
}
