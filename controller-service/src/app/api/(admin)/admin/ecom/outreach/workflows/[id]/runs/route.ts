import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { listRuns, startRunsForContacts, startRunsForList, startTestRun, TestRunInputError } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID, type IdCtx } from '../../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const STATUSES = ['running', 'waiting', 'completed', 'failed', 'cancelled'] as const

// GET ?status=&before= → { runs } newest first, phones masked.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  const q = req.nextUrl.searchParams
  const status = q.get('status')
  if (status && !(STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: 'Unknown status' }, { status: 400 })
  try {
    const runs = await listRuns(id, { status: (status as (typeof STATUSES)[number]) || undefined, before: q.get('before') || undefined, limit: Math.min(Number(q.get('limit')) || 50, 200) })
    return NextResponse.json({ runs })
  } catch (e) {
    if (e instanceof TestRunInputError) return NextResponse.json({ error: e.message, missing: e.missing.map(f => f.path) }, { status: 400 })
    return failure(e)
  }
}

const Fields = z.record(z.string(), z.unknown())
const Body = z.object({
  contactIds: z.array(z.string().uuid()).min(1).max(500).optional(),
  listId: z.string().uuid().optional(),
  test: z.object({ phone: z.string().trim().min(1).max(20), contact: Fields.optional(), triggerData: Fields.optional() }).optional(),
})

// POST { contactIds? | listId? | test?: { phone, contact, triggerData } } → starts runs. A test must carry every field a
// real run gets from its source (400 names the missing ones) and goes only to one of the program's test numbers.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { contactIds, listId, test } = parsed.data
  if ([contactIds, listId, test].filter(Boolean).length !== 1) return NextResponse.json({ error: 'Give exactly one of contactIds, listId or test' }, { status: 400 })
  try {
    if (contactIds) return NextResponse.json(await startRunsForContacts(id, contactIds, admin), { status: 201 })
    if (listId) return NextResponse.json(await startRunsForList(id, listId, admin), { status: 201 })

    const t = test!
    // The engine refuses a test missing any field a real run carries (TestRunInputError) and one not to a test number.
    const out = await startTestRun(id, { phone: t.phone, contact: t.contact, triggerData: t.triggerData }, admin)
    if ('skipped' in out) {
      if (out.skipped === 'not_test_number') return NextResponse.json({ error: "A test run only goes to one of the program's test numbers (Outreach settings)" }, { status: 400 })
      return NextResponse.json({ error: `The test was not started: ${out.skipped}` }, { status: 409 })
    }
    return NextResponse.json({ run: out.run }, { status: 201 })
  } catch (e) {
    if (e instanceof TestRunInputError) return NextResponse.json({ error: e.message, missing: e.missing.map(f => f.path) }, { status: 400 })
    return failure(e)
  }
}
