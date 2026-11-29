// How the Clouds & nodes page reaches the cluster: the pod's ServiceAccount in the cluster, else the kubeconfig
// file INFRA_KUBECONFIG names, else not at all. Never KUBECONFIG or ~/.kube/config: a developer Mac's default
// context is an unrelated cluster.

export interface ClusterConnection {
  mode: 'in-cluster' | 'kubeconfig'
  /** Cluster name to show (INFRA_CLUSTER_NAME, else the kubeconfig's cluster, else 'jeffi'). */
  name: string
  server: string
  ca?: Buffer
  token?: string
  cert?: Buffer
  key?: Buffer
  insecure?: boolean
}

export type ConnectionResult = { ok: true; conn: ClusterConnection } | { ok: false; reason: string; kubeconfig: string | null }

type Y = Record<string, any>

const scalar = (raw: string): any => {
  const v = raw.trim()
  if (v === '' || v === '~' || v === 'null') return null
  if (v === '{}') return {}
  if (v === '[]') return []
  if (v === 'true' || v === 'false') return v === 'true'
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1)
  return v
}

/**
 * The block YAML kubectl and k3s write (mappings, `- ` lists of mappings, plain or quoted scalars). JSON is
 * YAML too and is parsed as JSON. Anything fancier (anchors, multi-line strings) is not a kubeconfig we read.
 */
export function parseKubeconfig(text: string): Y {
  const t = text.trim()
  if (t.startsWith('{')) return JSON.parse(t)
  const lines = text
    .split(/\r?\n/)
    .map(l => l.replace(/\s+#.*$/, ''))
    .filter(l => l.trim() && !l.trim().startsWith('#') && l.trim() !== '---')
  let i = 0
  const indentOf = (l: string) => l.length - l.trimStart().length

  function block(indent: number): any {
    if (i >= lines.length) return null
    return lines[i].trimStart().startsWith('- ') || lines[i].trim() === '-' ? list(indentOf(lines[i])) : map(indent)
  }
  function entry(obj: Y, text: string, indent: number) {
    const m = /^([^:]+):(?:\s+(.*))?$/.exec(text)
    if (!m) throw new Error(`kubeconfig: cannot read "${text.slice(0, 40)}"`)
    const key = m[1].trim().replace(/^["']|["']$/g, '')
    if (m[2] !== undefined && m[2].trim() !== '') obj[key] = scalar(m[2])
    else if (i < lines.length && (indentOf(lines[i]) > indent || (indentOf(lines[i]) === indent && lines[i].trimStart().startsWith('- '))))
      obj[key] = block(indentOf(lines[i]))
    else obj[key] = null
  }
  function map(indent: number): Y {
    const obj: Y = {}
    while (i < lines.length && indentOf(lines[i]) === indent && !lines[i].trimStart().startsWith('- ')) {
      const text = lines[i].trim()
      i++
      entry(obj, text, indent)
    }
    return obj
  }
  function list(indent: number): any[] {
    const out: any[] = []
    while (i < lines.length && indentOf(lines[i]) === indent && lines[i].trimStart().startsWith('-')) {
      const rest = lines[i].trimStart().slice(1).trimStart()
      const itemIndent = indent + (lines[i].trimStart().length - rest.length)
      if (!rest) {
        i++
        out.push(block(i < lines.length ? indentOf(lines[i]) : indent))
        continue
      }
      if (!/^[^:\s][^:]*:(\s|$)/.test(rest)) {
        i++
        out.push(scalar(rest))
        continue
      }
      // "- key: v" opens a mapping whose other keys sit at the item's indent.
      lines[i] = ' '.repeat(itemIndent) + rest
      out.push(map(itemIndent))
    }
    return out
  }
  return block(0) ?? {}
}

const named = (arr: unknown, name: string | null | undefined): Y | undefined =>
  Array.isArray(arr) ? (arr.find((e: Y) => e?.name === name) as Y | undefined) : undefined

const b64 = (v: unknown) => (typeof v === 'string' && v ? Buffer.from(v, 'base64') : undefined)

/** The connection a kubeconfig's context (INFRA_KUBE_CONTEXT, else its current-context) describes. */
export function connectionFromKubeconfig(
  cfg: Y,
  opts: { context?: string | null; readFile?: (p: string) => Buffer; name?: string | null } = {}
): ClusterConnection {
  const ctxName = opts.context || cfg['current-context']
  const ctx = named(cfg.contexts, ctxName)?.context
  if (!ctx) throw new Error(`context "${ctxName ?? ''}" is not in the kubeconfig`)
  const cluster = named(cfg.clusters, ctx.cluster)?.cluster
  const user = named(cfg.users, ctx.user)?.user ?? {}
  if (!cluster?.server) throw new Error(`cluster "${ctx.cluster ?? ''}" has no server`)
  if (user.exec || user['auth-provider']) throw new Error('exec and auth-provider credentials are not supported; use a token or client certificate')
  const file = (p: unknown) => (typeof p === 'string' && p && opts.readFile ? opts.readFile(p) : undefined)
  const conn: ClusterConnection = {
    mode: 'kubeconfig',
    name: opts.name || String(ctx.cluster || 'jeffi'),
    server: String(cluster.server).replace(/\/+$/, ''),
    ca: b64(cluster['certificate-authority-data']) ?? file(cluster['certificate-authority']),
    token: typeof user.token === 'string' && user.token ? user.token : undefined,
    cert: b64(user['client-certificate-data']) ?? file(user['client-certificate']),
    key: b64(user['client-key-data']) ?? file(user['client-key']),
    insecure: cluster['insecure-skip-tls-verify'] === true,
  }
  if (!conn.token && !(conn.cert && conn.key)) throw new Error('the kubeconfig user has no token or client certificate')
  return conn
}

const SA_DIR = '/var/run/secrets/kubernetes.io/serviceaccount'

/** Pick how to reach the cluster. Reads files only; never throws. */
export async function clusterConnection(env: NodeJS.ProcessEnv = process.env): Promise<ConnectionResult> {
  const fs = await import('node:fs')
  const name = env.INFRA_CLUSTER_NAME || null
  if (env.KUBERNETES_SERVICE_HOST && fs.existsSync(`${SA_DIR}/token`)) {
    try {
      const host = env.KUBERNETES_SERVICE_HOST.includes(':') ? `[${env.KUBERNETES_SERVICE_HOST}]` : env.KUBERNETES_SERVICE_HOST
      return {
        ok: true,
        conn: {
          mode: 'in-cluster',
          name: name || 'jeffi',
          server: `https://${host}:${env.KUBERNETES_SERVICE_PORT || 443}`,
          token: fs.readFileSync(`${SA_DIR}/token`, 'utf8').trim(),
          ca: fs.readFileSync(`${SA_DIR}/ca.crt`),
        },
      }
    } catch (e) {
      return { ok: false, reason: `ServiceAccount unreadable: ${(e as Error).message}`, kubeconfig: null }
    }
  }
  const path = env.INFRA_KUBECONFIG?.trim()
  if (!path) return { ok: false, reason: 'The controller is not running in the cluster and INFRA_KUBECONFIG is not set.', kubeconfig: null }
  const os = await import('node:os')
  const resolved = path.startsWith('~/') ? `${os.homedir()}${path.slice(1)}` : path
  try {
    const cfg = parseKubeconfig(fs.readFileSync(resolved, 'utf8'))
    return { ok: true, conn: connectionFromKubeconfig(cfg, { context: env.INFRA_KUBE_CONTEXT, readFile: p => fs.readFileSync(p), name }) }
  } catch (e) {
    return { ok: false, reason: `INFRA_KUBECONFIG: ${(e as Error).message}`, kubeconfig: path }
  }
}
