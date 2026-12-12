import type { NextRequest } from 'next/server'
import { handleWaitingForm } from '@controller/lib/outreach/workflows/items/form-wait'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The form of a Wait on form submitted ($execution.resumeFormUrl): lib/outreach/workflows/items/form-wait.ts.

type Ctx = { params: Promise<{ token: string }> }
const route = async (request: NextRequest, { params }: Ctx) => handleWaitingForm(request, (await params).token)

export const GET = route
export const POST = route
