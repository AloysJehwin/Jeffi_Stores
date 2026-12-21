import 'server-only'
import { NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import type { SendRefusal } from './deliver'

// A refused send as the API answers it: 404 for a missing chat, 409 with a code the UI can act on otherwise.

const KEY: Record<SendRefusal, string> = {
  not_found: 'conversationNotFound',
  no_number: 'teamWaNoNumber',
  no_consent: 'teamWaNoConsent',
  opted_out: 'teamWaOptedOut',
  suppressed: 'teamWaSuppressed',
  window_closed: 'teamWaWindowClosed',
}

export async function refusalResponse(code: SendRefusal): Promise<NextResponse> {
  const error = await controllerApi(KEY[code])
  return code === 'not_found' ? NextResponse.json({ error }, { status: 404 }) : NextResponse.json({ error, code }, { status: 409 })
}
