import crypto from 'crypto'
import fs from 'fs'
import { ConnectorNotConfigured, liveCallsAllowed, listEnv, missingEnv, type Connector, type ConnectorStatus, type ConnectorTarget, type GrantMember } from './types'

// Azure: an Entra guest invitation (Microsoft emails the member) plus one allowlisted built-in role at an allowlisted
// scope. The app registration signs in with the controller pod's federated token (or a client secret) and may only
// invite guests and assign the allowlisted roles to users at those scopes. Revoke removes the role assignment only.

const REQUIRED = ['TEAM_AZURE_TENANT_ID', 'TEAM_AZURE_CLIENT_ID', 'TEAM_AZURE_SUBSCRIPTION_ID']
const ROLE_GUIDS: Record<string, string> = {
  Reader: 'acdd72a7-3385-48ef-bd42-f606fba81ae7',
  'Key Vault Secrets User': '4633458b-17de-408a-b874-0445c86b69e6',
  'Key Vault Reader': '21090545-7ca7-4776-b22c-e363652d74d2',
  'Monitoring Reader': '43d0d8ad-25c7-4714-9337-8ba259a9fe05',
}
const NAME = /^[\w.()-]{1,90}$/
const GRAPH = 'https://graph.microsoft.com'
const ARM = 'https://management.azure.com'

let retryDelayMs = 5000
/** Tests shorten the wait for a fresh guest to replicate. */
export function _setRetryDelay(ms: number) {
  retryDelayMs = ms
}

interface Parsed {
  id: string
  role: string
  guid: string
  scope: string
}

function parseTarget(raw: string): Parsed | null {
  const at = raw.indexOf('@')
  if (at < 1) return null
  const role = raw.slice(0, at).trim()
  const s = raw.slice(at + 1).trim()
  const guid = ROLE_GUIDS[role]
  const sub = process.env.TEAM_AZURE_SUBSCRIPTION_ID?.trim()
  if (!guid || !sub || !s) return null
  let scope: string | null = null
  if (s.startsWith('/')) {
    if (s.toLowerCase().startsWith(`/subscriptions/${sub.toLowerCase()}/resourcegroups/`) && /^[\w./()-]+$/.test(s) && !s.includes('..') && !s.endsWith('/')) scope = s
  } else if (NAME.test(s)) scope = `/subscriptions/${sub}/resourceGroups/${s}`
  else {
    const [rg, vault, ...rest] = s.split('/')
    if (!rest.length && vault && NAME.test(rg) && NAME.test(vault)) scope = `/subscriptions/${sub}/resourceGroups/${rg}/providers/Microsoft.KeyVault/vaults/${vault}`
  }
  return scope ? { id: raw, role, guid, scope } : null
}

function parsedTargets(): Parsed[] {
  return listEnv('TEAM_AZURE_ROLES', 'Reader@jeffi-prod-cin')
    .map(parseTarget)
    .filter((p): p is Parsed => !!p)
}

/** Allowlisted Role@scope pairs; other roles, subscriptions, the subscription root and management groups are dropped. */
export function azureTargets(): ConnectorTarget[] {
  return parsedTargets().map(p => ({ id: p.id, label: p.id }))
}

/** Deterministic role-assignment name (UUID v5-shaped from sha1) so a retried grant hits the same assignment. */
export function assignmentName(scope: string, guid: string, principalId: string): string {
  const b = crypto.createHash('sha1').update(`${scope}|${guid}|${principalId}`).digest().subarray(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

class HttpError extends Error {
  constructor(message: string, public status: number, public code: string) {
    super(message)
  }
}

async function call(method: string, url: string, token: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!res.ok) {
    const code = String(json?.error?.code || '')
    const msg = json?.error?.message || text.slice(0, 200) || res.statusText
    throw new HttpError(`Azure ${method} ${new URL(url).pathname} failed (${res.status}${code ? ` ${code}` : ''}): ${msg}`, res.status, code)
  }
  return { status: res.status, json }
}

async function accessToken(scope: 'graph' | 'arm'): Promise<string> {
  const form = new URLSearchParams({
    client_id: process.env.TEAM_AZURE_CLIENT_ID!,
    scope: scope === 'graph' ? `${GRAPH}/.default` : `${ARM}/.default`,
    grant_type: 'client_credentials',
  })
  const secret = process.env.TEAM_AZURE_CLIENT_SECRET?.trim()
  if (secret) form.set('client_secret', secret)
  else {
    const file = process.env.TEAM_AZURE_FEDERATED_TOKEN_FILE || process.env.AZURE_FEDERATED_TOKEN_FILE
    if (!file) throw new Error('No Azure credential: TEAM_AZURE_CLIENT_SECRET or a federated token file (the controller pod has one).')
    form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer')
    form.set('client_assertion', fs.readFileSync(file, 'utf8').trim())
  }
  const res = await fetch(`https://login.microsoftonline.com/${process.env.TEAM_AZURE_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json?.access_token) throw new Error(`Azure token request failed (${res.status}): ${json?.error_description || json?.error || res.statusText}`)
  return json.access_token
}

function ready() {
  if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('azure')
  if (!liveCallsAllowed()) throw new Error('Live Azure calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
}

function guard(target: string): Parsed {
  ready()
  const t = parsedTargets().find(p => p.id === target)
  if (!t) throw new Error(`${target} is not an allowlisted Azure target.`)
  return t
}

/** Resource groups the allowlisted targets sit in (the Activity Log is read per resource group). */
export function azureResourceGroups(): string[] {
  return [...new Set(parsedTargets().map(p => p.scope.split('/')[4]).filter(Boolean))]
}

/** Read-only ARM GET with the connector's credential (the activity feed); follows nothing, the caller pages. */
export async function azureArmGet(url: string): Promise<any> {
  ready()
  if (!url.startsWith(`${ARM}/`)) throw new Error('Not an Azure Resource Manager URL.')
  return (await call('GET', url, await accessToken('arm'))).json
}

export const azureSubscriptionId = () => process.env.TEAM_AZURE_SUBSCRIPTION_ID?.trim() || ''

const assignmentUrl = (scope: string, name: string) => `${ARM}${scope}/providers/Microsoft.Authorization/roleAssignments/${name}?api-version=2022-04-01`
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export const azureConnector: Connector = {
  id: 'azure',
  label: 'Azure',
  status(): ConnectorStatus {
    const missing = missingEnv(...REQUIRED)
    return {
      id: 'azure',
      label: 'Azure',
      configured: missing.length === 0,
      missing,
      targets: azureTargets(),
      grants: 'A Microsoft Entra guest invitation (Microsoft emails the member) and the chosen built-in role at its allowlisted scope. Revoking removes the role assignment; the guest account stays until removed by hand.',
      notes: [process.env.TEAM_AZURE_CLIENT_SECRET?.trim() ? 'Signs in with a client secret.' : 'Signs in with the controller pod’s federated token (no secret), so it acts only from the pod.'],
      setup: [
        'Register the Entra app "jeffi-team-access" with the Microsoft Graph application permission User.Invite.All and grant admin consent.',
        'Add a federated credential: issuer https://oidc.jeffistores.in, subject system:serviceaccount:jeffi:jeffi-stores-controller-service, audience api://AzureADTokenExchange (no client secret needed).',
        'Give its service principal Role Based Access Control Administrator at each allowlisted scope, with a condition that allows only the allowlisted roles for principal type User.',
        'Put TEAM_AZURE_TENANT_ID, TEAM_AZURE_CLIENT_ID and TEAM_AZURE_SUBSCRIPTION_ID in the controller secrets; optionally TEAM_AZURE_ROLES (Role@scope, comma separated). infra/deploy/azure/team-access.sh does all of this.',
      ],
    }
  },

  async grant(m: GrantMember, target) {
    const t = guard(target)
    const sub = process.env.TEAM_AZURE_SUBSCRIPTION_ID!.trim()
    const graph = await accessToken('graph')
    const invite = await call('POST', `${GRAPH}/v1.0/invitations`, graph, {
      invitedUserEmailAddress: m.email,
      invitedUserDisplayName: m.name || undefined,
      inviteRedirectUrl: `https://portal.azure.com/${process.env.TEAM_AZURE_TENANT_ID}`,
      sendInvitationMessage: true,
    })
    const principalId = invite.json?.invitedUser?.id
    if (!principalId) throw new Error('Azure invitation returned no user id.')
    const arm = await accessToken('arm')
    const roleDefinitionId = `/subscriptions/${sub}/providers/Microsoft.Authorization/roleDefinitions/${t.guid}`
    const name = assignmentName(t.scope, t.guid, principalId)
    const body = { properties: { roleDefinitionId, principalId, principalType: 'User', description: `Jeffi controller grant for member ${m.id}` } }
    const ref: Record<string, unknown> = { principalId, scope: t.scope, roleDefinitionId, assignmentName: name }
    for (let attempt = 0; ; attempt++) {
      try {
        await call('PUT', assignmentUrl(t.scope, name), arm, body)
        return ref
      } catch (err) {
        const e = err as HttpError
        if (e.status === 409 && e.code === 'RoleAssignmentExists') return { ...ref, preexisting: true }
        // A fresh guest may not have replicated to ARM yet.
        if (e.status === 400 && e.code === 'PrincipalNotFound' && attempt < 6) {
          await sleep(retryDelayMs)
          continue
        }
        throw err
      }
    }
  },

  // Works from the stored ref, so a grant whose target has since left the allowlist can still be revoked.
  async revoke(_m, _target, ref) {
    ready()
    const name = typeof ref.assignmentName === 'string' && /^[0-9a-f-]{36}$/.test(ref.assignmentName) ? ref.assignmentName : ''
    if (!name || ref.preexisting) return
    const sub = process.env.TEAM_AZURE_SUBSCRIPTION_ID!.trim().toLowerCase()
    const scope = typeof ref.scope === 'string' ? ref.scope : ''
    if (!scope.toLowerCase().startsWith(`/subscriptions/${sub}/resourcegroups/`) || !/^[\w./()-]+$/.test(scope) || scope.includes('..')) throw new Error('The grant has no valid Azure scope to revoke.')
    try {
      await call('DELETE', assignmentUrl(scope, name), await accessToken('arm'))
    } catch (err) {
      if ((err as HttpError).status !== 404) throw err
    }
  },
}
