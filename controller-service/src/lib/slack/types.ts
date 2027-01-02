// Shared by the server and the controller's screens: no server imports here.

export interface SlackChannel {
  id: string
  name: string
  private: boolean
}

export interface SlackStatus {
  connected: boolean
  workspace: string | null
  bot: string | null
  channel: { id: string; name: string } | null
  connectedBy: string | null
  connectedAt: string | null
}

/** A part of a page, as it goes to Slack: figures or fields, rows of a table, or a line of text. */
export interface DetailSection {
  heading?: string
  facts?: [string, string][]
  columns?: string[]
  rows?: string[][]
  /** Rows of the table that were left out. */
  more?: number
  text?: string
}

/** What the team's Slack app may do: post, and list the channels to choose from. */
export const SLACK_SCOPES = ['chat:write', 'chat:write.public', 'channels:read', 'groups:read'] as const

const MANIFEST = {
  display_information: { name: 'Jeffi Controller', description: 'Posts what the team sends from the controller' },
  features: { bot_user: { display_name: 'Jeffi Controller', always_online: false } },
  oauth_config: { scopes: { bot: [...SLACK_SCOPES] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
}

/** Opens Slack's "create an app" page with everything filled in. */
export const SLACK_APP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(MANIFEST))}`
