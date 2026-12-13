import type { NextRequest } from 'next/server'
import { chatPreflight, handleChatPath } from '@controller/lib/outreach/workflows/items/chat-trigger'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// The public chat of an n8n-style Chat Trigger: <workflowId>/<nodeId> (lib/outreach/workflows/items/chat-trigger.ts).

type Ctx = { params: Promise<{ path: string[] }> }
const route = async (request: NextRequest, { params }: Ctx) => handleChatPath(request, (await params).path)

export const GET = route
export const POST = route
export const OPTIONS = (request: NextRequest) => chatPreflight(request)
