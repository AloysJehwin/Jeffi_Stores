// One interface for every cloud a controller member can be given access to. Each connector has its own
// least-privilege credential and an allowlist of grantable targets; nothing admin-level is grantable.

export type ConnectorId = 'aws' | 'azure' | 'github' | 'tailscale'
export const CONNECTOR_IDS: ConnectorId[] = ['aws', 'azure', 'github', 'tailscale']

export interface ConnectorTarget {
  id: string
  label: string
}

export interface ConnectorStatus {
  id: ConnectorId
  label: string
  /** Credentials present and the connector can act. */
  configured: boolean
  /** Settings still missing (names only, never values). */
  missing: string[]
  targets: ConnectorTarget[]
  /** What the founder does to set it up. */
  setup: string[]
  /** What a grant gives. */
  grants: string
  /** Facts about how it acts (where its credential comes from, when it expires). */
  notes?: string[]
}

export interface GrantMember {
  id: string
  email: string
  name: string | null
  /** Their GitHub username (My profile); the GitHub connector needs it. */
  githubLogin?: string | null
}

export interface Connector {
  id: ConnectorId
  label: string
  status(): ConnectorStatus
  /** Gives the access; returns what revoke needs later (stored on the grant). Throws on failure. */
  grant(member: GrantMember, target: string): Promise<Record<string, unknown>>
  /** Takes it back; a no-op when it is already gone. Throws on failure. */
  revoke(member: GrantMember, target: string, ref: Record<string, unknown>): Promise<void>
  /** Re-reads a grant still waiting on the member (an invitation): the updated ref, or null when the invitation is gone. */
  check?(member: GrantMember, target: string, ref: Record<string, unknown>): Promise<Record<string, unknown> | null>
}

export class ConnectorNotConfigured extends Error {
  constructor(id: ConnectorId) {
    super(`The ${id} connector is not configured.`)
  }
}

/** Live cloud calls happen only in production, or when TEAM_ACCESS_LIVE=1 is set on purpose (tests mock the SDKs). */
export function liveCallsAllowed(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.TEAM_ACCESS_LIVE === '1'
}

export function listEnv(name: string, fallback: string): string[] {
  return (process.env[name] || fallback)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
}

export const missingEnv = (...names: string[]) => names.filter(n => !process.env[n]?.trim())
