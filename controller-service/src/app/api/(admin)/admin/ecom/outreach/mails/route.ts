import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { afterResponse } from '@/lib/shared/after-response'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { listMails } from '@controller/lib/outreach/mail/list'
import { MAIL_STATES } from '@controller/lib/outreach/mail/model'
import { sendDue } from '@controller/lib/outreach/mail/send'
import { endThreads, MailsError, releaseThreads } from '@controller/lib/outreach/mail/threads'
import { OPEN_COUNTRIES } from '@controller/lib/outreach/shops/contact-rules'
import { queryFilters } from '@controller/lib/shared/query-filters'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const ListSchema = z.object({
  state: z.array(z.enum(MAIL_STATES)).optional(),
  country: z.array(z.enum(OPEN_COUNTRIES as [string, ...string[]])).optional(),
  test: z.literal('true').optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
})
const ActSchema = z.object({ action: z.enum(['release', 'stop']), ids: z.array(z.string().uuid()).min(1).max(200) })

// GET ?state&country&test=true&q&page → the mails to businesses, drafts first. state and country take several values ("draft|sent").
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = ListSchema.safeParse(queryFilters(req.nextUrl.searchParams, ['state', 'country']))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { test, ...filter } = parsed.data
  try {
    return NextResponse.json(await listMails({ ...filter, test: !!test }))
  } catch (e) {
    return serverError(e)
  }
}

// POST { action: 'release', ids } → a person has read these drafts: they go out in their turn, with their follow-ups.
// POST { action: 'stop', ids } → takes them back: no further mail goes out. No opt-out.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = ActSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { action, ids } = parsed.data
  try {
    if (action === 'stop') return NextResponse.json({ changed: await endThreads({ ids }, 'stopped', 'staff') })
    const changed = await releaseThreads(ids, admin.label)
    await afterResponse(() => sendDue())
    return NextResponse.json({ changed })
  } catch (e) {
    // The page has the words for each code.
    if (e instanceof MailsError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    return serverError(e)
  }
}
