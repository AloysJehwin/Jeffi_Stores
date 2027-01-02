import { query, queryOne } from '@/lib/shared/db'
import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { TeamError } from '../team-access/errors'
import { SlackError, slackCall } from './api'
import { slackMessage } from './message'
import type { DetailSection, SlackChannel, SlackStatus } from './types'

// The team's own Slack workspace: connected once with a bot token (Team & access, Slack), then any member can send the
// page they are on to a channel. The token is stored encrypted and never returned.

interface Row {
  token_enc: string
  workspace_name: string | null
  bot_name: string | null
  channel_id: string | null
  channel_name: string | null
  connected_by_name: string | null
  connected_at: string
}

const read = () =>
  queryOne<Row>(
    `SELECT s.token_enc, s.workspace_name, s.bot_name, s.channel_id, s.channel_name, COALESCE(u.name, u.email) AS connected_by_name, s.connected_at
       FROM team_slack_connection s LEFT JOIN controller_users u ON u.id = s.connected_by WHERE s.id = 1`
  )

const statusOf = (r: Row | null): SlackStatus => ({
  connected: !!r,
  workspace: r?.workspace_name ?? null,
  bot: r?.bot_name ?? null,
  channel: r?.channel_id ? { id: r.channel_id, name: r.channel_name ?? r.channel_id } : null,
  connectedBy: r?.connected_by_name ?? null,
  connectedAt: r?.connected_at ?? null,
})

export const slackStatus = async (): Promise<SlackStatus> => statusOf(await read())

async function connected(): Promise<{ row: Row; token: string }> {
  const row = await read()
  if (!row) throw new TeamError(409, 'Slack is not connected yet. An administrator connects it in Team & access, Slack.')
  return { row, token: decryptToken(row.token_enc) }
}

const audit = (s: ControllerSession, action: string, summary: string, req: Request, metadata?: Record<string, unknown>) =>
  controllerAudit({ actorId: s.userId, actorEmail: s.email, action, entityType: 'slack', entityId: 'team', summary, metadata, request: req })

export async function connectSlack(s: ControllerSession, raw: unknown, req: Request): Promise<SlackStatus> {
  const token = typeof raw === 'string' ? raw.trim() : ''
  if (!/^xoxb-[A-Za-z0-9-]{20,}$/.test(token)) throw new TeamError(400, 'This is not a bot token. It starts with xoxb- and is on the app page in Slack under OAuth & Permissions.')
  const who = await slackCall<{ team?: string; team_id: string; user?: string }>('auth.test', token).catch(err => {
    throw err instanceof SlackError && err.code === 'invalid_auth' ? new TeamError(400, 'Slack does not accept this token. Copy it again from the app page.') : err
  })
  // Another workspace's channel would not be found, so the chosen one is kept only for the same workspace.
  await query(
    `INSERT INTO team_slack_connection (id, token_enc, workspace_id, workspace_name, bot_name, connected_by)
     VALUES (1, $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET token_enc = EXCLUDED.token_enc, workspace_id = EXCLUDED.workspace_id, workspace_name = EXCLUDED.workspace_name,
       bot_name = EXCLUDED.bot_name, connected_by = EXCLUDED.connected_by, connected_at = now(),
       channel_id = CASE WHEN team_slack_connection.workspace_id = EXCLUDED.workspace_id THEN team_slack_connection.channel_id END,
       channel_name = CASE WHEN team_slack_connection.workspace_id = EXCLUDED.workspace_id THEN team_slack_connection.channel_name END`,
    [encryptToken(token), who.team_id, who.team ?? null, who.user ?? null, s.userId]
  )
  void audit(s, 'slack_connected', `Connected Slack${who.team ? ` (${who.team})` : ''}`, req)
  return slackStatus()
}

export async function disconnectSlack(s: ControllerSession, req: Request): Promise<SlackStatus> {
  await query(`DELETE FROM team_slack_connection WHERE id = 1`)
  void audit(s, 'slack_disconnected', 'Disconnected Slack', req)
  return slackStatus()
}

/** The channels the app can see: public ones, and private ones it was invited to. */
export async function slackChannels(): Promise<SlackChannel[]> {
  const { token } = await connected()
  const list = async (types: string) => {
    const out: SlackChannel[] = []
    let cursor = ''
    for (let page = 0; page < 5; page++) {
      const r = await slackCall<{ channels?: { id: string; name: string; is_private?: boolean }[]; response_metadata?: { next_cursor?: string } }>('conversations.list', token, { types, exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) })
      out.push(...(r.channels ?? []).map(c => ({ id: c.id, name: c.name, private: !!c.is_private })))
      cursor = r.response_metadata?.next_cursor ?? ''
      if (!cursor) break
    }
    return out
  }
  const all = await list('public_channel,private_channel').catch(err => {
    if (err instanceof SlackError && err.code === 'missing_scope') return list('public_channel')
    throw err
  })
  return all.sort((a, b) => a.name.localeCompare(b.name))
}

export async function setSlackChannel(s: ControllerSession, id: unknown, req: Request): Promise<SlackStatus> {
  const channel = (await slackChannels()).find(c => c.id === id)
  if (!channel) throw new TeamError(400, 'Choose one of the channels.')
  await query(`UPDATE team_slack_connection SET channel_id = $1, channel_name = $2 WHERE id = 1`, [channel.id, channel.name])
  void audit(s, 'slack_channel_changed', `Slack messages go to #${channel.name}`, req)
  return slackStatus()
}

export interface SlackSend {
  channelId?: string
  title: string
  /** The page's path on this host. */
  path: string
  note?: string
  details?: DetailSection[]
}

export async function sendToSlack(s: ControllerSession, m: SlackSend, req: Request): Promise<{ channel: string; link: string | null }> {
  const { row, token } = await connected()
  const channel = m.channelId || row.channel_id
  if (!channel) throw new TeamError(400, 'Choose a channel.')
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0].trim()
  const url = new URL(m.path, `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https'}://${host || 'localhost'}`).toString()
  const sent = await slackCall<{ channel: string; ts: string }>('chat.postMessage', token, {
    channel,
    ...slackMessage({ title: m.title, url, sender: s.name || s.email, note: m.note, details: m.details }),
    unfurl_links: false,
    unfurl_media: false,
  })
  void audit(s, 'slack_sent', `Sent "${m.title.slice(0, 120)}" to Slack`, req, { path: m.path.split('?')[0], channel: sent.channel })
  const link = await slackCall<{ permalink?: string }>('chat.getPermalink', token, { channel: sent.channel, message_ts: sent.ts }).catch(() => null)
  return { channel: sent.channel, link: link?.permalink ?? null }
}
