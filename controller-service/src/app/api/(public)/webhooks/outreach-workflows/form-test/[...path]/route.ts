import type { NextRequest } from 'next/server'
import { handleForm } from '@controller/lib/outreach/workflows/items/form-trigger'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The test page of an n8n-style Form Trigger (lib/outreach/workflows/items/form-trigger.ts).

type Ctx = { params: Promise<{ path: string[] }> }
const route = async (request: NextRequest, { params }: Ctx) => handleForm(request, ['form-test', ...(await params).path])

export const GET = route
export const POST = route
