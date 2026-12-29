import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { isSupportLanguage } from '@/lib/support/types'
import { supportGate } from '@controller/lib/owner-support/access'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { translateDraft, translateTheirs } from '@controller/lib/owner-support/translate'
import { MAX_BODY } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const lang = z.string().refine(isSupportLanguage, 'Unsupported language')
const Body = z.union([
  z.object({ lang, ids: z.array(uuid).min(1).max(40) }),
  z.object({ lang, text: z.string().trim().min(1).max(MAX_BODY) }),
])
type Ctx = { params: Promise<{ id: string }> }

/**
 * Their messages (`ids`) in the member's chat language, or the member's reply (`text`) in theirs before it goes out.
 * Nothing is sent or stored. A reply that can't be translated answers 402 (empty AI wallet) or 502, with a code.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const b = parsed.data
  if ('ids' in b) return NextResponse.json(await translateTheirs(person, b.ids, b.lang))
  const r = await translateDraft(b.text, b.lang)
  if (r.same) return NextResponse.json({ text: b.text, same: true })
  if (!r.text) return NextResponse.json({ code: r.walletEmpty ? 'wallet_empty' : 'unavailable' }, { status: r.walletEmpty ? 402 : 502 })
  return NextResponse.json({ text: r.text, same: false })
}
