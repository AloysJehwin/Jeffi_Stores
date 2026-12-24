import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { normalizeQuery } from '@jeffi/list-filters'
import { OUTREACH_CONTACTS_ENTITY } from '@/lib/filters/entities/outreach-contacts'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { outreachPool } from '@controller/lib/outreach/db'
import { listContactsByQuery } from '@controller/lib/outreach/contacts'
import { CONTACT_STATUSES } from '@controller/lib/outreach/types'

export const dynamic = 'force-dynamic'

const Query = z.object({
  program: z.string().default('showcase-offer'),
  status: z.string().optional(),
  list: z.string().optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// GET ?program&page&pageSize + the outreach.contacts filter params (status=a|b, language, list=<name>, city,
// category, source, created_from/_to, next_attempt_from/_to, consent, has_site, handed_off, open_question, dnd, attempts_min/_max, q)
// → contacts, newest activity first. Old links: status=a,b still works and list=<uuid> becomes that list's name.
// Flags filter as flag_<name> (the ready-made ones) and flag_other.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const sp = req.nextUrl.searchParams
  const parsed = Query.safeParse(Object.fromEntries(sp))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { program, status, list, page, pageSize } = parsed.data
  const bad = status?.split(/[,|]/).map(s => s.trim()).find(s => s && !(CONTACT_STATUSES as readonly string[]).includes(s))
  if (bad) return NextResponse.json({ error: `Unknown status: ${bad}` }, { status: 400 })
  try {
    const params = new URLSearchParams(sp)
    if (list && UUID.test(list.trim())) {
      const r = await outreachPool().query(`SELECT name FROM outreach_lists WHERE id = $1`, [list.trim()])
      // An unknown id stays as is: no list carries a uuid for a name, so nothing matches.
      if (r.rows[0]?.name) params.set('list', r.rows[0].name)
    }
    const q = normalizeQuery(OUTREACH_CONTACTS_ENTITY, params)
    return NextResponse.json(await listContactsByQuery(program, q, page, pageSize))
  } catch (e) {
    return serverError(e)
  }
}
