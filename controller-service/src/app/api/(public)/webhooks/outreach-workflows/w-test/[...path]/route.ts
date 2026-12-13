import type { NextRequest } from 'next/server'
import { handleWebhookPath, webhookPreflight } from '@controller/lib/outreach/workflows/items/webhook-http'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The test address of an n8n-style Webhook node: the call becomes the listening editor's sample (lib/outreach/workflows/items/webhook-http.ts).

type Ctx = { params: Promise<{ path: string[] }> }
const route = async (request: NextRequest, { params }: Ctx) => handleWebhookPath(request, ['w-test', ...(await params).path])

export const GET = route
export const POST = route
export const PUT = route
export const PATCH = route
export const DELETE = route
export const HEAD = route
export const OPTIONS = webhookPreflight
