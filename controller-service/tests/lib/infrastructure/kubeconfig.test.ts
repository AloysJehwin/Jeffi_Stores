import { describe, it, expect, vi, beforeEach } from 'vitest'

const fsm = vi.hoisted(() => ({ existsSync: vi.fn(), readFileSync: vi.fn() }))
vi.mock('node:fs', () => ({ default: fsm, ...fsm }))

import { parseKubeconfig, connectionFromKubeconfig, clusterConnection } from '@controller/lib/infrastructure/kubeconfig'

const K3S = `apiVersion: v1
clusters:
- cluster:
    certificate-authority-data: Q0E=
    server: https://127.0.0.1:6443
  name: default
contexts:
- context:
    cluster: default
    user: default
  name: default
current-context: default
kind: Config
preferences: {}
users:
- name: default
  user:
    client-certificate-data: Q0VSVA==
    client-key-data: S0VZ
`

describe('parseKubeconfig', () => {
  it('reads the k3s file: lists at the key indent, empty preferences, current-context', () => {
    const c = parseKubeconfig(K3S)
    expect(c.apiVersion).toBe('v1')
    expect(c.kind).toBe('Config')
    expect(c.preferences).toEqual({})
    expect(c['current-context']).toBe('default')
    expect(c.clusters).toEqual([{ cluster: { 'certificate-authority-data': 'Q0E=', server: 'https://127.0.0.1:6443' }, name: 'default' }])
    expect(c.contexts[0]).toEqual({ context: { cluster: 'default', user: 'default' }, name: 'default' })
    expect(c.users[0].user).toEqual({ 'client-certificate-data': 'Q0VSVA==', 'client-key-data': 'S0VZ' })
  })

  it('reads an indented list under its key and CRLF line endings', () => {
    const text = ['clusters:', '  - name: a', '    cluster:', '      server: https://a:6443', 'current-context: a'].join('\r\n')
    const c = parseKubeconfig(text)
    expect(c.clusters).toEqual([{ name: 'a', cluster: { server: 'https://a:6443' } }])
    expect(c['current-context']).toBe('a')
  })

  it('parses JSON input', () => {
    const obj = { 'current-context': 'x', clusters: [{ name: 'x', cluster: { server: 'https://x' } }] }
    expect(parseKubeconfig(JSON.stringify(obj))).toEqual(obj)
    expect(() => parseKubeconfig('{not json')).toThrow()
  })

  it('unquotes scalars and maps booleans, nulls and scalar list items', () => {
    const c = parseKubeconfig(['server: "https://a:6443"', "name: 'my cluster'", 'insecure-skip-tls-verify: true', 'other: false', 'empty: ~', 'tags:', '- one', '- two'].join('\n'))
    expect(c).toEqual({ server: 'https://a:6443', name: 'my cluster', 'insecure-skip-tls-verify': true, other: false, empty: null, tags: ['one', 'two'] })
  })

  it('ignores comments, blank lines and the document marker', () => {
    const c = parseKubeconfig(['# top comment', '---', '', 'a: 1 # trailing', '   # indented comment', 'b: two'].join('\n'))
    expect(c).toEqual({ a: '1', b: 'two' })
  })

  it('returns an empty object for empty text and throws on an unreadable line', () => {
    expect(parseKubeconfig('')).toEqual({})
    expect(() => parseKubeconfig('just words')).toThrow(/cannot read/)
  })
})

const cfg = (user: Record<string, unknown>, cluster: Record<string, unknown> = { server: 'https://k:6443/' }) => ({
  'current-context': 'c1',
  contexts: [
    { name: 'c1', context: { cluster: 'k', user: 'u' } },
    { name: 'c2', context: { cluster: 'k2', user: 'u' } },
  ],
  clusters: [
    { name: 'k', cluster },
    { name: 'k2', cluster: { server: 'https://other:6443' } },
  ],
  users: [{ name: 'u', user }],
})

describe('connectionFromKubeconfig', () => {
  it('uses the current-context, strips the trailing slash and accepts a token user', () => {
    const c = connectionFromKubeconfig(cfg({ token: 'tok' }))
    expect(c).toMatchObject({ mode: 'kubeconfig', name: 'k', server: 'https://k:6443', token: 'tok', insecure: false })
  })

  it('takes an explicit context over the current one and an explicit display name', () => {
    const c = connectionFromKubeconfig(cfg({ token: 't' }), { context: 'c2', name: 'prod' })
    expect(c.server).toBe('https://other:6443')
    expect(c.name).toBe('prod')
  })

  it('decodes base64 CA, client certificate and key', () => {
    const c = connectionFromKubeconfig(parseKubeconfig(K3S))
    expect(c.ca?.toString()).toBe('CA')
    expect(c.cert?.toString()).toBe('CERT')
    expect(c.key?.toString()).toBe('KEY')
    expect(c.token).toBeUndefined()
  })

  it('reads file-path credentials through readFile and honours insecure-skip-tls-verify', () => {
    const readFile = vi.fn((p: string) => Buffer.from(`file:${p}`))
    const c = connectionFromKubeconfig(
      cfg({ 'client-certificate': '/c.pem', 'client-key': '/k.pem' }, { server: 'https://k:6443', 'certificate-authority': '/ca.pem', 'insecure-skip-tls-verify': true }),
      { readFile }
    )
    expect(c.ca?.toString()).toBe('file:/ca.pem')
    expect(c.cert?.toString()).toBe('file:/c.pem')
    expect(c.key?.toString()).toBe('file:/k.pem')
    expect(c.insecure).toBe(true)
  })

  it('throws on a missing context, a cluster without a server, exec/auth-provider users and users without a credential', () => {
    expect(() => connectionFromKubeconfig(cfg({ token: 't' }), { context: 'nope' })).toThrow(/context "nope" is not in the kubeconfig/)
    expect(() => connectionFromKubeconfig({})).toThrow(/is not in the kubeconfig/)
    expect(() => connectionFromKubeconfig(cfg({ token: 't' }, {}))).toThrow(/has no server/)
    expect(() => connectionFromKubeconfig(cfg({ exec: { command: 'aws' } }))).toThrow(/exec and auth-provider/)
    expect(() => connectionFromKubeconfig(cfg({ 'auth-provider': { name: 'gcp' } }))).toThrow(/exec and auth-provider/)
    expect(() => connectionFromKubeconfig(cfg({}))).toThrow(/no token or client certificate/)
    expect(() => connectionFromKubeconfig(cfg({ 'client-certificate-data': 'Q0VSVA==' }))).toThrow(/no token or client certificate/)
  })
})

describe('clusterConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fsm.existsSync.mockReturnValue(false)
  })

  it('is not connected without a ServiceAccount or INFRA_KUBECONFIG, and says so', async () => {
    const r = await clusterConnection({} as unknown as NodeJS.ProcessEnv)
    expect(r).toMatchObject({ ok: false, kubeconfig: null })
    expect((r as { reason: string }).reason).toMatch(/INFRA_KUBECONFIG/)
  })

  it('uses the in-cluster ServiceAccount when the pod has one', async () => {
    fsm.existsSync.mockReturnValue(true)
    fsm.readFileSync.mockImplementation((p: string) => (p.endsWith('/token') ? 'sa-token\n' : Buffer.from('CA')))
    const r = await clusterConnection({ KUBERNETES_SERVICE_HOST: '10.43.0.1', KUBERNETES_SERVICE_PORT: '443', INFRA_CLUSTER_NAME: 'jeffi-prod' } as unknown as NodeJS.ProcessEnv)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.conn).toMatchObject({ mode: 'in-cluster', name: 'jeffi-prod', server: 'https://10.43.0.1:443', token: 'sa-token' })
  })

  it('brackets an IPv6 service host and reports an unreadable ServiceAccount', async () => {
    fsm.existsSync.mockReturnValue(true)
    fsm.readFileSync.mockImplementation(() => {
      throw new Error('EACCES')
    })
    const r = await clusterConnection({ KUBERNETES_SERVICE_HOST: 'fd00::1' } as unknown as NodeJS.ProcessEnv)
    expect(r).toMatchObject({ ok: false, kubeconfig: null })
    expect((r as { reason: string }).reason).toMatch(/ServiceAccount unreadable: EACCES/)
    fsm.readFileSync.mockImplementation((p: string) => (p.endsWith('/token') ? 't' : Buffer.from('CA')))
    const ok = await clusterConnection({ KUBERNETES_SERVICE_HOST: 'fd00::1' } as unknown as NodeJS.ProcessEnv)
    if (ok.ok) expect(ok.conn.server).toBe('https://[fd00::1]:443')
  })

  it('reads the kubeconfig INFRA_KUBECONFIG names, with its context and cluster name', async () => {
    fsm.readFileSync.mockReturnValue(K3S)
    const r = await clusterConnection({ INFRA_KUBECONFIG: '/etc/jeffi/kube.yaml', INFRA_KUBE_CONTEXT: 'default', INFRA_CLUSTER_NAME: 'jeffi' } as unknown as NodeJS.ProcessEnv)
    expect(fsm.readFileSync).toHaveBeenCalledWith('/etc/jeffi/kube.yaml', 'utf8')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.conn).toMatchObject({ mode: 'kubeconfig', name: 'jeffi', server: 'https://127.0.0.1:6443' })
  })

  it('reports a parse error as not connected, with the path', async () => {
    fsm.readFileSync.mockReturnValue('{broken')
    const r = await clusterConnection({ INFRA_KUBECONFIG: '/etc/jeffi/kube.yaml' } as unknown as NodeJS.ProcessEnv)
    expect(r).toMatchObject({ ok: false, kubeconfig: '/etc/jeffi/kube.yaml' })
    expect((r as { reason: string }).reason).toMatch(/^INFRA_KUBECONFIG: /)
  })

  it('never reads KUBECONFIG or ~/.kube/config', async () => {
    const r = await clusterConnection({ KUBECONFIG: '/home/dev/.kube/config' } as unknown as NodeJS.ProcessEnv)
    expect(r.ok).toBe(false)
    const paths = fsm.readFileSync.mock.calls.map(c => String(c[0]))
    expect(paths).not.toContain('/home/dev/.kube/config')
    expect(paths.some(p => p.includes('.kube'))).toBe(false)
  })
})
