import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { chatPageUrl, formPageUrl, getListenState, setListening, testUrl, triggerUrl, webhookPathUrl } from '@controller/lib/outreach/workflows/webhooks'
import { UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// The webhook trigger's test call (WP2.3). GET → { listening, until, sample, url, testUrl }; POST → listens for 2 minutes (a POST to
// the test URL in that time is kept as the sample instead of starting a run); DELETE → stops listening.

async function state(id: string) {
  const s = await getListenState(id)
  if (!s) return NextResponse.json({ error: await controllerApi('workflowNotFound') }, { status: 404 })
  // The n8n-style Webhook and Form Trigger nodes add their own path to these bases.
  const base = { webhook: webhookPathUrl(''), webhookTest: webhookPathUrl('', true), form: formPageUrl(''), formTest: formPageUrl('', true), chat: chatPageUrl('') }
  return NextResponse.json({ listening: s.listening, until: s.listening ? s.until : null, sample: s.sample, url: triggerUrl(id), testUrl: testUrl(id), base })
}

export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  return state(id)
}

export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  if (!(await setListening(id, true))) return NextResponse.json({ error: await controllerApi('workflowNotFound') }, { status: 404 })
  return state(id)
}

export async function DELETE(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  await setListening(id, false)
  return state(id)
}
