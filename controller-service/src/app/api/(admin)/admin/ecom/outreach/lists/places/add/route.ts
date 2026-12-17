import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { ImportError } from '@controller/lib/outreach/import'
import { PlacesError } from '@controller/lib/outreach/places/client'
import { addFromSearch } from '@controller/lib/outreach/places/leads'
import { PLACES_MAX_RESULTS } from '@controller/lib/outreach/places/model'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const AddSchema = z
  .object({
    searchId: z.string().uuid(),
    placeIds: z.array(z.string().trim().min(10).max(300)).min(1).max(PLACES_MAX_RESULTS),
    listId: z.string().uuid().nullable().optional(),
    name: z.string().trim().max(120).optional(),
    // "" / "default": the built-in Showcase agent.
    agentId: z.string().trim().max(64).nullable().optional(),
  })
  .refine(b => !!b.listId || !!b.name, { message: 'name the new list, or pick a list', path: ['name'] })

const UUID = /^[0-9a-f-]{36}$/i

// POST { searchId, placeIds, listId | name (+ agentId) } → adds the ticked businesses as contacts.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = AddSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const agent = parsed.data.agentId && parsed.data.agentId !== 'default' ? parsed.data.agentId : null
  if (agent && !UUID.test(agent)) return NextResponse.json({ error: 'agentId: not an agent id' }, { status: 400 })
  try {
    const out = await addFromSearch({ searchId: parsed.data.searchId, placeIds: parsed.data.placeIds, listId: parsed.data.listId ?? null, name: parsed.data.name ?? null, skillId: agent, actor: admin })
    return NextResponse.json(out, { status: 201 })
  } catch (e) {
    if (e instanceof PlacesError || e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
