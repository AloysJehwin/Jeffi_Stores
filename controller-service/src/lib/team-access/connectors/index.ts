import { awsConnector } from './aws'
import { azureConnector } from './azure'
import { githubConnector } from './github'
import { tailscaleConnector } from './tailscale'
import { CONNECTOR_IDS, type Connector, type ConnectorId, type ConnectorStatus } from './types'

export * from './types'
export { awsConnector, azureConnector, githubConnector, tailscaleConnector }

export const CONNECTORS: Record<ConnectorId, Connector> = { aws: awsConnector, azure: azureConnector, github: githubConnector, tailscale: tailscaleConnector }

export function connectorFor(id: unknown): Connector | null {
  return typeof id === 'string' && (CONNECTOR_IDS as string[]).includes(id) ? CONNECTORS[id as ConnectorId] : null
}

export const connectorStatuses = (): ConnectorStatus[] => CONNECTOR_IDS.map(id => CONNECTORS[id].status())
