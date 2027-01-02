import type { NextRequest } from 'next/server'
import { connectSlack, disconnectSlack, setSlackChannel, slackStatus } from '@controller/lib/slack/connection'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// The team's Slack connection (Team & access, Slack). PUT { token } connects, PUT { channelId } sets where messages go
// by default, DELETE disconnects. The token is never returned.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', () => slackStatus())
}

export async function PUT(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => {
    const b = await body(req)
    return 'token' in b ? connectSlack(s, b.token, req) : setSlackChannel(s, b.channelId, req)
  })
}

export async function DELETE(req: NextRequest) {
  return controllerRoute(req, 'team:write', s => disconnectSlack(s, req))
}
