import { TeamError } from '../team-access/errors'

// The few Slack Web API calls the controller makes, with the team's own bot token. Errors come back in plain words.

const TIMEOUT_MS = 10_000

const RECONNECT = 'Slack no longer accepts the saved token. Connect it again in Team & access, Slack.'
const SAID: Record<string, string> = {
  invalid_auth: RECONNECT,
  not_authed: RECONNECT,
  token_revoked: RECONNECT,
  token_expired: RECONNECT,
  account_inactive: RECONNECT,
  channel_not_found: 'Slack does not know this channel, or the app is not in it. Invite the app to the channel first.',
  not_in_channel: 'The app is not in this channel. Invite it to the channel in Slack first.',
  is_archived: 'This channel is archived in Slack.',
  missing_scope: 'The Slack app is missing a permission. Create it again with the link on the Slack tab, or add the permission there.',
  restricted_action: 'This workspace does not let apps post in that channel.',
  ratelimited: 'Slack is busy. Try again in a minute.',
}

export class SlackError extends TeamError {
  constructor(public code: string) {
    super(code === 'ratelimited' ? 429 : 400, SAID[code] ?? `Slack refused: ${code.replace(/[^a-z0-9_.-]/gi, '').slice(0, 60) || 'unknown error'}`)
  }
}

/** Slack takes JSON only for methods that change something; the reading ones want a query string. */
const READS = new Set(['conversations.list', 'chat.getPermalink'])

export async function slackCall<T>(method: string, token: string, params: Record<string, unknown> = {}): Promise<T> {
  const auth = { authorization: `Bearer ${token}` }
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let res: Response
  try {
    res = READS.has(method)
      ? await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params as Record<string, string>)}`, { headers: auth, signal })
      : await fetch(`https://slack.com/api/${method}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(params), signal })
  } catch {
    throw new TeamError(502, 'Slack could not be reached. Try again.')
  }
  if (res.status === 429) throw new SlackError('ratelimited')
  const data = (await res.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null
  if (!data) throw new TeamError(502, 'Slack could not be reached. Try again.')
  if (!data.ok) throw new SlackError(data.error ?? 'unknown_error')
  return data
}
