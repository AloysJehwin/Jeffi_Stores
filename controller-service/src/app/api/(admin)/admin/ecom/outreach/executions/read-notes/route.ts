import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { readableInputs } from '@controller/lib/outreach/notes-fields'
import { readNotes } from '@controller/lib/outreach/notes-read'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

// POST { notes, names, values } → { found, dropped, error? }: what the notes say for the empty inputs among `names`, for
// the start form to fill and show before anything starts. A small AI call, so :write.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const body: unknown = await req.json().catch(() => null)
  const b = isRecord(body) ? body : {}
  const notes = typeof b.notes === 'string' ? b.notes : ''
  if (!notes.trim()) return NextResponse.json({ error: await controllerApi('notesEmpty') }, { status: 400 })
  const names = Array.isArray(b.names) ? b.names.filter((n): n is string => typeof n === 'string').slice(0, 100) : []
  const fields = readableInputs(names)
  if (!fields.length) return NextResponse.json({ found: {}, dropped: [] })
  return NextResponse.json(await readNotes(notes, isRecord(b.values) ? b.values : {}, fields))
}
