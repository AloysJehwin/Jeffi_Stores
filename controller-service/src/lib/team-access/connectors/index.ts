import { awsConnector } from './aws'
import { CONNECTOR_IDS, ConnectorNotConfigured, listEnv, missingEnv, type Connector, type ConnectorId, type ConnectorStatus } from './types'

export * from './types'

// Azure, GitHub and Tailscale sit behind the same interface. Their credentials don't exist yet (founder steps), so each
// reports what is missing and refuses to act; their API calls land with their credentials.
function pending(def: { id: ConnectorId; label: string; env: string[]; targetsEnv: string; targetsDefault: string; grants: string; setup: string[] }): Connector {
  const status = (): ConnectorStatus => {
    const missing = missingEnv(...def.env)
    return {
      id: def.id,
      label: def.label,
      // Not wired to its API yet: never "configured", whatever the env says.
      configured: false,
      missing: missing.length ? missing : ['connector code (lands with the credentials)'],
      targets: listEnv(def.targetsEnv, def.targetsDefault).map(t => ({ id: t, label: t })),
      grants: def.grants,
      setup: def.setup,
    }
  }
  const refuse = async (): Promise<never> => {
    throw new ConnectorNotConfigured(def.id)
  }
  return { id: def.id, label: def.label, status, grant: refuse, revoke: refuse }
}

export const azureConnector = pending({
  id: 'azure',
  label: 'Azure',
  env: ['TEAM_AZURE_TENANT_ID', 'TEAM_AZURE_CLIENT_ID', 'TEAM_AZURE_CLIENT_SECRET'],
  targetsEnv: 'TEAM_AZURE_ROLES',
  targetsDefault: 'Reader@jeffi-prod-cin,Key Vault Secrets User@jeffi-dev-kv',
  grants: 'A Microsoft Graph B2B invitation (Microsoft emails the member) and the chosen role at its allowlisted scope.',
  setup: [
    'Register an Entra app "jeffi-team-access" and grant admin consent for User.Invite.All.',
    'Give it User Access Administrator with an ABAC condition that allows only the allowlisted roles at the allowlisted scopes (Reader on jeffi-prod-cin, Key Vault Secrets User on the developer vault).',
    'Put TEAM_AZURE_TENANT_ID, TEAM_AZURE_CLIENT_ID and TEAM_AZURE_CLIENT_SECRET in Key Vault; optionally TEAM_AZURE_ROLES (role@scope, comma separated).',
  ],
})

export const githubConnector = pending({
  id: 'github',
  label: 'GitHub',
  env: ['TEAM_GITHUB_APP_ID', 'TEAM_GITHUB_PRIVATE_KEY', 'TEAM_GITHUB_ORG'],
  targetsEnv: 'TEAM_GITHUB_TEAMS',
  targetsDefault: 'developers',
  grants: 'Membership of the chosen team in the organisation, through a GitHub App.',
  setup: [
    'Give the organisation’s GitHub App the Members (read and write) permission and install it on the org.',
    'Put TEAM_GITHUB_APP_ID, TEAM_GITHUB_PRIVATE_KEY and TEAM_GITHUB_ORG in Key Vault; optionally TEAM_GITHUB_TEAMS.',
  ],
})

export const tailscaleConnector = pending({
  id: 'tailscale',
  label: 'Tailscale',
  env: ['TEAM_TAILSCALE_API_KEY', 'TEAM_TAILSCALE_TAILNET'],
  targetsEnv: 'TEAM_TAILSCALE_TAGS',
  targetsDefault: 'tag:dev',
  grants: 'A tailnet invitation; the member’s devices get the chosen tag.',
  setup: ['Create a Tailscale API key (or OAuth client) limited to user invites and device tagging.', 'Put TEAM_TAILSCALE_API_KEY and TEAM_TAILSCALE_TAILNET in Key Vault; optionally TEAM_TAILSCALE_TAGS.'],
})

export const CONNECTORS: Record<ConnectorId, Connector> = { aws: awsConnector, azure: azureConnector, github: githubConnector, tailscale: tailscaleConnector }

export function connectorFor(id: unknown): Connector | null {
  return typeof id === 'string' && (CONNECTOR_IDS as string[]).includes(id) ? CONNECTORS[id as ConnectorId] : null
}

export const connectorStatuses = (): ConnectorStatus[] => CONNECTOR_IDS.map(id => CONNECTORS[id].status())
