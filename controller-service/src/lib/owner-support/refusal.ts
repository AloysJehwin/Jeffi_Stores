import 'server-only'
import { NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { refusalResponse } from '@controller/lib/team-whatsapp/refusal'
import type { SendRefusal } from '@controller/lib/team-whatsapp/deliver'

// A refused reply, template or start as the API answers it: 404 when the conversation is gone, 503 when the
// templates can't be read, else 409 with a code the composer explains in its own words.

const TEAM = new Set<string>(['no_number', 'no_consent', 'opted_out', 'suppressed', 'window_closed'])

export async function refusal(code: string): Promise<NextResponse> {
  if (code === 'not_found') return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (TEAM.has(code)) return refusalResponse(code as SendRefusal)
  if (code === 'template_unavailable') return NextResponse.json({ error: await controllerApi('notFound'), code }, { status: 409 })
  return NextResponse.json({ error: await controllerApi('invalidBody'), code }, { status: 409 })
}

/** messaging-service didn't answer: the template list (or a send that needs it) can't go on. */
export async function templatesDown(): Promise<NextResponse> {
  return NextResponse.json({ error: await controllerApi('notFound'), code: 'templates_down' }, { status: 503 })
}
