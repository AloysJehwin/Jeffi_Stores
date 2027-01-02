import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { sendToSlack, slackChannels, slackStatus } from '@controller/lib/slack/connection'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

const line = z.string().max(2000)
const Send = z.object({
  channelId: z.string().regex(/^[A-Z0-9]{6,20}$/).optional(),
  title: z.string().trim().min(1).max(300),
  path: z.string().max(2000).regex(/^\/(?![/\\])/),
  note: z.string().trim().max(2000).optional(),
  details: z
    .array(
      z.object({
        heading: z.string().max(300).optional(),
        facts: z.array(z.tuple([z.string().max(300), line])).max(60).optional(),
        columns: z.array(z.string().max(200)).max(20).optional(),
        rows: z.array(z.array(line).max(20)).max(30).optional(),
        more: z.number().int().min(0).optional(),
        text: line.optional(),
      })
    )
    .max(40)
    .optional(),
})

/** Whether Slack is connected, and the channels to choose from. */
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'collab:read', async () => {
    const status = await slackStatus()
    return { status, channels: status.connected ? await slackChannels() : [] }
  })
}

/** Sends what a member sees on a page to a channel. */
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'collab:write', async s => {
    const b = Send.safeParse(await req.json().catch(() => null))
    if (!b.success) return NextResponse.json({ error: 'This page could not be sent to Slack.' }, { status: 400 })
    return sendToSlack(s, b.data, req)
  })
}
