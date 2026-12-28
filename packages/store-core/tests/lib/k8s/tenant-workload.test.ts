import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderTenantWorkload } from '@/lib/k8s/tenant-workload'
import { legacySpecFor } from '@/lib/compute/legacy'
import { agentNodeUserData } from '@/lib/k8s/node-user-data'
import { resourcePath } from '@/lib/k8s/client'
import { routeFor } from '@/lib/service-routing'
import { matchIngress } from '../../helpers/traefik-match'

const hosts = (slug: string) => [
  `${slug}.jeffistores.in`,
  `admin-${slug}.jeffistores.in`,
  `vault-${slug}.jeffistores.in`,
]
const appDep = (objs: any[]): any => objs.find(o => o.kind === 'Deployment' && o.metadata.name.endsWith('-controller-service'))
const envOf = (d: any) => Object.fromEntries(d.spec.template.spec.containers[0].env.map((e: any) => [e.name, e.value]))
const byKind = (objs: any[], kind: string, name?: string) =>
  objs.filter(o => o.kind === kind && (!name || o.metadata.name === name))

// Names with two dots or more are asked as written, not first with the cluster's search endings.
const NDOTS = { options: [{ name: 'ndots', value: '2' }] }

describe('renderTenantWorkload', () => {
  it('basic: one pod on its own node, no HPA/PDB, isolated namespace', () => {
    const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme') })
    expect(objs[0]).toMatchObject({ kind: 'Namespace', metadata: { name: 'tenant-acme' } })
    expect(objs.every(o => o.kind === 'Namespace' || o.metadata.namespace === 'tenant-acme')).toBe(true)
    const app = appDep(objs) as any
    expect(app.metadata.name).toBe('acme-controller-service')
    expect(app.spec.replicas).toBe(1)
    expect(app.spec.template.spec.nodeSelector).toEqual({ 'jeffi.io/tenant': 'acme' })
    expect(app.spec.template.spec.automountServiceAccountToken).toBe(false)
    expect(app.spec.template.spec.dnsConfig).toEqual(NDOTS)
    expect(envOf(app)).toMatchObject({
      WEB_CONCURRENCY: '1',
      IN_PROCESS_CRON: 'false',
      CLIENT_CERT_PROXY: 'traefik',
      MESSAGING_URL: 'http://acme-messaging-service:3101',
      DOCUMENTS_URL: 'http://acme-document-service:3102',
    })
    // The store's own messaging + document services, pinned to it.
    for (const name of ['acme-messaging-service', 'acme-document-service']) {
      expect(envOf(byKind(objs, 'Deployment', name)[0])).toMatchObject({ SERVICE_TENANT_SLUG: 'acme', DB_IAM_AUTH: 'true' })
      expect(byKind(objs, 'Deployment', name)[0].spec.template.spec.dnsConfig).toEqual(NDOTS)
      expect(byKind(objs, 'Service', name)).toHaveLength(1)
    }
    expect(byKind(objs, 'HorizontalPodAutoscaler')).toHaveLength(0)
    expect(byKind(objs, 'PodDisruptionBudget')).toHaveLength(0)
    // Allows first, so `isolate` only narrows once they are applied.
    expect(byKind(objs, 'NetworkPolicy').map(o => o.metadata.name)).toEqual(['allow-traefik', 'allow-platform', 'allow-platform-db', 'allow-app-db', 'isolate'])
    // Tenant pods never mount the platform CA key.
    expect(JSON.stringify(app)).not.toContain('platform-ca')
  })

  it('quota leaves room for the rolling-update surge pod + redis', () => {
    for (const plan of ['basic', 'growth', 'pro', 'enterprise']) {
      const objs = renderTenantWorkload({ slug: 'acme', plan, hosts: hosts('acme') }) as any[]
      const quota = parseInt(byKind(objs, 'ResourceQuota')[0].spec.hard['limits.memory'])
      const hpa = byKind(objs, 'HorizontalPodAutoscaler')[0]
      const app = appDep(objs)
      const redis = byKind(objs, 'Deployment', 'redis')[0]
      const podMem = parseInt(app.spec.template.spec.containers[0].resources.limits.memory)
      const max = hpa?.spec.maxReplicas ?? app.spec.replicas
      const redisMem = parseInt(redis.spec.template.spec.containers[0].resources.limits.memory)
      expect(quota).toBeGreaterThanOrEqual(podMem * (max + 1) + redisMem)
    }
  })

  it('pro: dedicated node with toleration, HPA and PDB', () => {
    const objs = renderTenantWorkload({ slug: 'big', plan: 'pro', hosts: hosts('big') })
    const spec = (appDep(objs) as any).spec.template.spec
    expect(spec.nodeSelector).toEqual({ 'jeffi.io/tenant': 'big' })
    expect(spec.tolerations[0]).toMatchObject({ key: 'jeffi.io/tenant', value: 'big', effect: 'NoSchedule' })
    expect((byKind(objs, 'HorizontalPodAutoscaler')[0] as any).spec).toMatchObject({ minReplicas: 2, maxReplicas: 3 })
    expect(byKind(objs, 'PodDisruptionBudget')).toHaveLength(3)
  })

  it('renders from a compute choice: servers, generation, copies per service and the database pool', () => {
    const compute = {
      node: { placement: 'dedicated' as const, type: 't4g.medium', count: 2 },
      db: { mode: 'dedicated' as const, class: 'db.t4g.small', storageGb: 20, multiAz: false },
      services: {
        storefront: { replicas: 2, maxReplicas: 4, size: 'M' as const },
        admin: { replicas: 1, maxReplicas: 1, size: 'S' as const },
        business: { replicas: 1, maxReplicas: 1, size: 'S' as const },
        messaging: { replicas: 1, maxReplicas: 2, size: 'S' as const },
        documents: { replicas: 1, maxReplicas: 1, size: 'L' as const },
      },
    }
    const objs = renderTenantWorkload({ slug: 'big', plan: 'growth', hosts: hosts('big'), compute, dbPoolMax: 6, nodeGen: 3 }) as any[]
    const app = appDep(objs)
    expect(app.spec.template.spec.nodeSelector).toEqual({ 'jeffi.io/tenant': 'big', 'jeffi.io/gen': '3' })
    expect(app.spec.template.spec.topologySpreadConstraints[0].topologyKey).toBe('kubernetes.io/hostname')
    expect(envOf(app).DB_POOL_MAX).toBe('6')
    expect(envOf(byKind(objs, 'Deployment', 'big-document-service')[0]).DB_POOL_MAX).toBe('6')
    expect(byKind(objs, 'Deployment', 'big-document-service')[0].spec.template.spec.containers[0].resources.limits.memory).toBe('640Mi')
    expect(byKind(objs, 'HorizontalPodAutoscaler').map(h => [h.metadata.name, h.spec.maxReplicas])).toEqual([
      ['big-controller-service', 4],
      ['big-messaging-service', 2],
    ])
    expect(byKind(objs, 'PodDisruptionBudget').map(p => p.metadata.name)).toEqual(['big-controller-service'])
    expect(objs[0].metadata.labels['jeffi.io/placement']).toBe('dedicated')
  })

  it('routes admin-{slug} through tenant mTLS and everything else through the default TLS option', () => {
    const objs = renderTenantWorkload({
      slug: 'acme',
      plan: 'basic',
      hosts: [...hosts('acme'), 'invoice-acme.jeffistores.in'],
    }) as any[]
    const store = byKind(objs, 'IngressRoute', 'controller')[0] as any
    const docs = byKind(objs, 'IngressRoute', 'documents')[0] as any
    expect(docs.spec.routes[0].match).toBe('Host(`invoice-acme.jeffistores.in`)')
    expect(docs.spec.routes[0].services).toEqual([
      { name: 'acme-document-service', port: 3102, strategy: 'RoundRobin', passHostHeader: true, serversTransport: 'jeffi-edge-backend@kubernetescrd' },
    ])
    expect(docs.spec.routes[0].middlewares.map((m: any) => m.name)).toEqual(['strip-client-cert', 'class-service'])
    const admin = byKind(objs, 'IngressRoute', 'admin')[0] as any
    expect(store.spec.routes[0].match).toBe('Host(`acme.jeffistores.in`) || Host(`vault-acme.jeffistores.in`)')
    expect(admin.spec.routes[0].match).toBe('Host(`admin-acme.jeffistores.in`)')
    expect(admin.spec.tls.options.name).toBe('tenant-mtls')
    expect(admin.spec.routes[0].middlewares.map((m: any) => m.name)).toEqual(['strip-client-cert', 'pass-client-cert', 'class-admin'])
    expect(store.spec.routes[0].middlewares.map((m: any) => m.name)).toEqual(['strip-client-cert', 'class-page'])
  })

  it('issues an HTTP-01 certificate per verified custom domain', () => {
    const objs = renderTenantWorkload({
      slug: 'acme',
      plan: 'pro',
      hosts: hosts('acme'),
      customDomains: ['shop.acme.com'],
    }) as any[]
    const cert = byKind(objs, 'Certificate', 'custom-shop.acme.com')[0]
    expect(cert.spec).toMatchObject({ dnsNames: ['shop.acme.com'], issuerRef: { name: 'letsencrypt-http' } })
    const route = byKind(objs, 'IngressRoute', 'custom-shop.acme.com')[0]
    expect(route.spec.tls.secretName).toBe(cert.spec.secretName)
  })

  it('serves every app of a bought domain where its {slug} host goes', () => {
    const objs = renderTenantWorkload({ slug: 'acme', plan: 'pro', hosts: hosts('acme'), customDomains: ['acme.in', 'admin.acme.in', 'invoice.acme.in', 'business.acme.in'], layout: 'services' }) as any[]
    const admin = byKind(objs, 'IngressRoute', 'custom-admin.acme.in')[0]
    expect(admin.spec.tls).toMatchObject({ secretName: 'custom-admin.acme.in-tls', options: { name: 'tenant-mtls' } })
    expect(admin.spec.routes.every((r: any) => r.middlewares.some((m: any) => m.name === 'pass-client-cert'))).toBe(true)
    expect(byKind(objs, 'IngressRoute', 'custom-acme.in')[0].spec.tls.options).toBeUndefined()
    expect(byKind(objs, 'IngressRoute', 'custom-invoice.acme.in')[0].spec.routes[0].services[0].name).toBe('acme-document-service')
    expect(byKind(objs, 'IngressRoute', 'custom-business.acme.in')[0].spec.routes.some((r: any) => r.services[0].name === 'acme-business-service')).toBe(true)
    expect(byKind(objs, 'Certificate').map((c: any) => c.spec.dnsNames[0])).toEqual(expect.arrayContaining(['acme.in', 'admin.acme.in', 'invoice.acme.in', 'business.acme.in']))
  })

  it('uses the release image when given', () => {
    const objs = renderTenantWorkload({
      slug: 'a',
      plan: 'basic',
      hosts: hosts('a'),
      images: { controller: '708835965056.dkr.ecr.us-east-1.amazonaws.com/jeffi-stores:main-abc' },
    }) as any[]
    expect(appDep(objs).spec.template.spec.containers[0].image).toBe(
      '708835965056.dkr.ecr.us-east-1.amazonaws.com/jeffi-stores:main-abc'
    )
  })
})

describe('k8s helpers', () => {
  it('builds API paths for core, grouped and cluster-scoped kinds', () => {
    expect(resourcePath('Deployment', 'storefront', 'tenant-a')).toBe(
      '/apis/apps/v1/namespaces/tenant-a/deployments/storefront'
    )
    expect(resourcePath('StatefulSet', undefined, 'jeffi')).toBe('/apis/apps/v1/namespaces/jeffi/statefulsets')
    expect(resourcePath('Namespace', 'tenant-a')).toBe('/api/v1/namespaces/tenant-a')
    expect(resourcePath('IngressRoute', undefined, 'x')).toBe('/apis/traefik.io/v1alpha1/namespaces/x/ingressroutes')
    expect(() => resourcePath('Bogus')).toThrow()
  })

  it('renders agent user-data with quoted labels and taints', () => {
    const ud = agentNodeUserData({
      nodeName: 't-acme',
      labels: { 'jeffi.io/role': 'dedicated', 'jeffi.io/tenant': 'acme' },
      taints: ['jeffi.io/tenant=acme:NoSchedule'],
      server: 'https://172.31.1.1:6443',
    })
    expect(ud).toContain("'--node-label' 'jeffi.io/tenant=acme'")
    expect(ud).toContain("'--node-taint' 'jeffi.io/tenant=acme:NoSchedule'")
    expect(ud).toContain("K3S_URL='https://172.31.1.1:6443'")
    expect(ud).toContain('jeffi/production/k3s')
  })
})

describe('probes', () => {
  it('probe localhost: a tenant host 404s until activation', () => {
    const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme') }) as any[]
    const c = appDep(objs).spec.template.spec.containers[0]
    for (const p of [c.startupProbe, c.readinessProbe, c.livenessProbe])
      expect(p.httpGet.httpHeaders).toEqual([{ name: 'Host', value: 'localhost' }])
  })
})

describe('tracing env', () => {
  it('sends each tenant as its own service to in-cluster Coroot', () => {
    const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme') }) as any[]
    const env = Object.fromEntries(
      appDep(objs).spec.template.spec.containers[0].env.map((e: any) => [
        e.name,
        e.value,
      ])
    )
    expect(env.OTEL_SERVICE_NAME).toBe('acme-controller-service')
    expect(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT).toBe('http://coroot-coroot.observability:8080/v1/traces')
  })

  describe('separate store services', () => {
    const deps = (objs: any[]) => byKind(objs, 'Deployment').map((d: any) => d.metadata.name)
    const route = (objs: any[], name: string) => (byKind(objs, 'IngressRoute', name)[0] as any)?.spec.routes[0]

    it('runs storefront and admin, pinned to the store, and no controller', () => {
      const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), layout: 'services' }) as any[]
      expect(deps(objs)).toEqual(['redis', 'acme-storefront-service', 'acme-admin-service', 'acme-messaging-service', 'acme-document-service', 'acme-postgres'])
      const sf = byKind(objs, 'Deployment', 'acme-storefront-service')[0] as any
      expect(envOf(sf)).toMatchObject({ SERVICE_TENANT_SLUG: 'acme' })
      expect(sf.spec.template.spec.containers[0].image).toContain('jeffi-stores-storefront-service')
      expect(byKind(objs, 'IngressRoute', 'controller')).toEqual([])
      expect(route(objs, 'razorpay-webhook').match).toBe('Host(`jeffistores.in`) && (Path(`/api/webhooks/razorpay/acme`) || Path(`/api/webhooks/upi/acme`))')
      expect(route(objs, 'razorpay-webhook').middlewares.map((m: any) => m.name)).toEqual(['strip-client-cert', 'class-webhook'])
      // Admin restarts in place on a rollout; the storefront never drops below its copies.
      expect((byKind(objs, 'Deployment', 'acme-admin-service')[0] as any).spec.strategy.rollingUpdate).toEqual({ maxUnavailable: 1, maxSurge: 0 })
      expect(sf.spec.strategy.rollingUpdate).toEqual({ maxUnavailable: 0, maxSurge: 1 })
    })

    it('gives Pro its business portal on its own host', () => {
      const objs = renderTenantWorkload({ slug: 'acme', plan: 'pro', hosts: [...hosts('acme'), 'acme.business.jeffistores.in'], layout: 'services' }) as any[]
      expect(deps(objs)).toContain('acme-business-service')
      expect(matchIngress(objs, 'acme.business.jeffistores.in', '/signin')?.route.services).toMatchObject([{ name: 'acme-business-service', port: 3000 }])
    })

    // Traefik, given the rendered routes, sends each request where the apps' own gate (routeFor) expects it.
    // Paths the controller owns have no route of their own here: they reach a store service, which 404s them.
    describe('routes every path where routeFor does', () => {
      const PATHS = [
        '/', '/products/drill', '/cart', '/api/products', '/api/cart', '/api/admin/orders', '/api/admin/ecom/kyc',
        '/api/cron/cancel-stale-orders', '/api/cron/wallet-drift', '/api/internal/import/worker', '/api/ecom/onboard',
        '/api/webhooks/razorpay', '/api/webhooks/razorpay/acme', '/_next/static/chunks/a.js', '/_next/image',
        '/_admin/_next/static/chunks/a.js', '/_business/_next/static/media/f.woff2', '/_controller/_next/static/a.js',
        '/images/logo.png', '/manifest.webmanifest', '/ort/x.wasm', '/admin', '/admin/orders', '/admin/ecom',
        '/business', '/business/signin', '/ecom', '/certportal', '/legal/terms', '/settings/compute-pricing', '/login',
      ]
      const HOSTS = ['acme.jeffistores.in', 'admin-acme.jeffistores.in', 'vault-acme.jeffistores.in', 'acme.business.jeffistores.in', 'shop.acme.com']
      for (const plan of ['pro', 'basic']) {
        it(plan, () => {
          const objs = renderTenantWorkload({
            slug: 'acme', plan, hosts: [...hosts('acme'), 'acme.business.jeffistores.in'], customDomains: ['shop.acme.com'], layout: 'services',
          }) as any[]
          const hasBusiness = deps(objs).includes('acme-business-service')
          for (const host of HOSTS) {
            for (const path of PATHS) {
              const hit = matchIngress(objs, host, path)
              const want = routeFor(host, path)
              const got = hit?.route.services[0].name
              if (want === 'controller') expect(got, `${host}${path}`).toMatch(/^acme-(storefront|admin|business)-service$/)
              else expect(got, `${host}${path}`).toBe(`acme-${want === 'business' && !hasBusiness ? 'storefront' : want}-service`)
              const strips = (hit?.route.middlewares ?? []).some((m: any) => m.name === 'strip-asset-prefix')
              expect(strips, `${host}${path} strips its asset prefix`).toBe(/^\/_(admin|business|controller)\//.test(path) && want !== 'controller')
            }
          }
        })
      }
    })

    it('keeps traffic on the old app while the new services start', () => {
      const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), layout: 'services', routeTo: 'controller' }) as any[]
      expect(deps(objs)).toEqual(['redis', 'acme-controller-service', 'acme-storefront-service', 'acme-admin-service', 'acme-messaging-service', 'acme-document-service', 'acme-postgres'])
      const ctrl = byKind(objs, 'Deployment', 'acme-controller-service')[0] as any
      expect(ctrl.spec.replicas).toBe(1)
      expect(ctrl.spec.selector.matchLabels).toEqual({ app: 'controller-service', 'jeffi.io/tenant': 'acme' })
      expect(route(objs, 'controller').services).toMatchObject([{ name: 'acme-controller-service', port: 3000 }])
      expect(route(objs, 'admin').services).toMatchObject([{ name: 'acme-controller-service', port: 3000 }])
    })
  })
})

describe('platform link (platform on Azure, stores on AWS)', () => {
  const AZURE = { secrets: 'kubernetes' as const, dbIamAuth: false, dbSsl: 'require', nodeCidrs: ['100.64.0.0/10'] }
  const render = (platform?: any) => renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), layout: 'services', platform }) as any[]
  const c0 = (objs: any[], name: string) => byKind(objs, 'Deployment', name)[0].spec.template.spec.containers[0]
  const envOfC = (c: any) => Object.fromEntries(c.env.map((e: any) => [e.name, e.value]))
  const telemetry = { configMapRef: { name: 'jeffi-telemetry', optional: true } }

  it('renders exactly as before without a link, or with the default one', () => {
    expect(JSON.stringify(render())).toBe(JSON.stringify(render({ secrets: 'secretsmanager', dbIamAuth: true })))
    expect(JSON.stringify(render())).not.toContain('"secretRef"')
  })

  it('pods take their secret from the namespace copy; set env still wins', () => {
    const objs = render(AZURE)
    const sf = c0(objs, 'acme-storefront-service')
    expect(sf.envFrom).toEqual([telemetry, { secretRef: { name: 'env-jeffi-store' } }])
    expect(envOfC(sf)).toMatchObject({ SM_SECRET_ID: 'jeffi/store', SM_SECRET_FALLBACK_ID: 'jeffi/production', SECRETS_BACKEND: 'env' })
    expect(c0(objs, 'acme-messaging-service').envFrom).toEqual([telemetry, { secretRef: { name: 'env-jeffi-messaging-production' } }])
    expect(c0(objs, 'acme-postgres').envFrom).toBeUndefined()
    for (const d of byKind(objs, 'Deployment').filter((d: any) => d.metadata.name !== 'redis'))
      expect((d as any).spec.template.spec.automountServiceAccountToken).toBe(false)
  })

  it('lists the copies the namespace needs', async () => {
    const { tenantEnvSecrets } = await import('@/lib/k8s/tenant-workload')
    expect(tenantEnvSecrets(render(AZURE))).toEqual([
      { name: 'env-jeffi-store', id: 'jeffi/store', fallbackId: 'jeffi/production' },
      { name: 'env-jeffi-messaging-production', id: 'jeffi/messaging/production' },
      { name: 'env-jeffi-documents-production', id: 'jeffi/documents/production' },
    ])
    expect(tenantEnvSecrets(render())).toEqual([])
    const old = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), platform: AZURE }) as any[]
    expect(tenantEnvSecrets(old).map(s => s.name)).toContain('env-jeffi-production')
  })

  it('the flagship database by password over TLS; the store database untouched', () => {
    const objs = render(AZURE)
    const env = (n: string) => envOfC(c0(objs, n))
    for (const n of ['acme-messaging-service', 'acme-document-service']) expect(env(n)).toMatchObject({ DB_IAM_AUTH: 'false', DB_SSL: 'require' })
    expect(env('acme-storefront-service')).toMatchObject({ DB_IAM_AUTH: 'false', RDS_IAM_AUTH: 'false', CONTROL_PLANE_IAM_AUTH: 'false', DB_SSL: 'require', TENANT_DB_SLUG: 'acme' })
    // On-node Postgres keeps its own password Secret.
    expect(c0(objs, 'acme-storefront-service').env.find((e: any) => e.name === 'TENANT_DB_PASSWORD').valueFrom.secretKeyRef.name).toBe('acme-postgres')
    expect(env('acme-messaging-service')).not.toHaveProperty('RDS_IAM_AUTH')
  })

  it('admits node addresses beyond the VPC', () => {
    const from = (byKind(render(AZURE), 'NetworkPolicy', 'isolate')[0] as any).spec.ingress[0].from
    expect(from.slice(-2)).toEqual([{ ipBlock: { cidr: '172.31.0.0/16' } }, { ipBlock: { cidr: '100.64.0.0/10' } }])
  })
})

describe('the store database: login, TLS, network', () => {
  const CA = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----'
  const link = { secrets: 'secretsmanager' as const, dbIamAuth: true, dbSsl: 'verify', dbSslCa: CA }
  const render = (extra: any = {}) =>
    renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), layout: 'services', dbPassword: 'adminpw', dbAppPassword: 'apppw', platform: link, ...extra }) as any[]
  const pod = (objs: any[]) => byKind(objs, 'Deployment', 'acme-postgres')[0].spec.template.spec
  const env = (objs: any[], n: string) => Object.fromEntries(byKind(objs, 'Deployment', n)[0].spec.template.spec.containers[0].env.map((e: any) => [e.name, e]))

  it('the Secret carries the app login beside the admin one', () => {
    const sec = byKind(render(), 'Secret', 'acme-postgres')[0]
    expect(sec.stringData).toEqual({ username: 'jeffi', database: 'jeffi_stores', password: 'adminpw', 'app-username': 'jeffi_app', 'app-password': 'apppw' })
    expect(byKind(render({ dbPassword: undefined, dbAppPassword: undefined }), 'Secret', 'acme-postgres')[0].stringData).toEqual({ username: 'jeffi', database: 'jeffi_stores', 'app-username': 'jeffi_app' })
  })

  it('app pods log in as jeffi_app and verify the server', () => {
    const e = env(render(), 'acme-storefront-service')
    expect(e.TENANT_DB_USER.value).toBe('jeffi_app')
    expect(e.TENANT_DB_PASSWORD.valueFrom.secretKeyRef).toEqual({ name: 'acme-postgres', key: 'app-password', optional: true })
    expect(e.TENANT_DB_SSL.value).toBe('verify')
    expect(e.TENANT_DB_SSL_CA.value).toBe(CA)
    for (const n of ['acme-messaging-service', 'acme-document-service']) expect(env(render(), n).TENANT_DB_USER.value).toBe('jeffi_app')
    // The flagship link carries the same CA.
    expect(e.DB_SSL).toMatchObject({ value: 'verify' })
    expect(e.DB_SSL_CA.value).toBe(CA)
    expect(env(render(), 'acme-messaging-service').DB_SSL_CA.value).toBe(CA)
  })

  it('without a CA the pods keep today\'s unverified TLS', () => {
    const e = env(render({ platform: undefined }), 'acme-storefront-service')
    expect(e.TENANT_DB_USER.value).toBe('jeffi_app')
    expect(e).not.toHaveProperty('TENANT_DB_SSL')
    expect(e).not.toHaveProperty('TENANT_DB_SSL_CA')
    expect(e).not.toHaveProperty('DB_SSL_CA')
  })

  it('a cert-manager Certificate from the internal CA, for every name the service has', () => {
    const cert = byKind(render(), 'Certificate', 'acme-postgres-tls')[0]
    expect(cert.metadata.namespace).toBe('tenant-acme')
    expect(cert.spec).toMatchObject({
      secretName: 'acme-postgres-tls',
      issuerRef: { kind: 'ClusterIssuer', name: 'jeffi-db-ca' },
      duration: '87600h',
      dnsNames: ['acme-postgres', 'acme-postgres.tenant-acme', 'acme-postgres.tenant-acme.svc', 'acme-postgres.tenant-acme.svc.cluster.local'],
    })
    expect(cert.spec.renewBefore).toBeTruthy()
    // Not a custom-domain certificate: the pruner leaves it be.
    expect(cert.metadata.name.startsWith('custom-')).toBe(false)
  })

  it('tls-init copies the issued pair and writes pg_hba next to it', () => {
    const p = pod(render())
    const init = p.initContainers[0]
    expect(init.volumeMounts).toEqual(expect.arrayContaining([{ name: 'tls', mountPath: '/tls', readOnly: true }]))
    const sh = init.command[2]
    expect(sh).toContain('cp /tls/tls.crt "$D/server.crt"')
    expect(sh).toContain('cp /tls/tls.key "$D/server.key"')
    expect(sh).not.toContain('openssl')
    expect(sh).toContain('> "$D/pg_hba.conf"')
    for (const l of [
      'local all all scram-sha-256',
      'host all all 127.0.0.1/32 scram-sha-256',
      'host all all ::1/128 scram-sha-256',
      'hostssl all all 0.0.0.0/0 scram-sha-256',
      'hostssl all all ::/0 scram-sha-256',
      'hostnossl all all 0.0.0.0/0 reject',
      'hostnossl all all ::/0 reject',
    ])
      expect(sh).toContain(`'${l}'`)
    expect(sh).toMatch(/chmod 600 .*pg_hba\.conf/)
    // The pod waits for the Certificate's Secret.
    expect(p.volumes.find((v: any) => v.name === 'tls')).toEqual({ name: 'tls', secret: { secretName: 'acme-postgres-tls' } })
  })

  it('postgres runs with hba_file, scram, connection and DDL logging', () => {
    const args: string[] = pod(render()).containers[0].args
    const has = (a: string) => expect(args.some((x, i) => args[i - 1] === '-c' && x === a)).toBe(true)
    for (const a of [
      'hba_file=/var/lib/postgresql/data/pg_hba.conf',
      'password_encryption=scram-sha-256',
      'log_connections=on',
      'log_disconnections=on',
      'log_statement=ddl',
      'ssl=on',
    ])
      has(a)
  })

  describe('network policies', () => {
    const pol = (name: string) => byKind(render(), 'NetworkPolicy', name)[0].spec
    it('isolate leaves the database pod out, so the VPC and nodes cannot reach it', () => {
      const s = pol('isolate')
      expect(s.podSelector).toEqual({ matchExpressions: [{ key: 'app', operator: 'NotIn', values: ['acme-postgres'] }] })
      expect(s.ingress[0].from).toEqual(expect.arrayContaining([{ ipBlock: { cidr: '172.31.0.0/16' } }]))
    })
    it('the database takes the store\'s app pods and the platform\'s database clients on 5432 only', () => {
      const db = pol('allow-platform-db')
      expect(db.podSelector).toEqual({ matchLabels: { app: 'acme-postgres' } })
      expect(db.ingress).toHaveLength(1)
      expect(db.ingress[0].ports).toEqual([{ protocol: 'TCP', port: 5432 }])
      const ns = { namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'jeffi' } } }
      expect(db.ingress[0].from).toEqual([
        { ...ns, podSelector: { matchExpressions: [{ key: 'app', operator: 'In', values: ['controller-service', 'messaging-service', 'document-service', 'public-api-service', 'public-api-edge'] }] } },
        { ...ns, podSelector: { matchExpressions: [{ key: 'jeffi.io/release-job', operator: 'Exists' }] } },
        { ...ns, podSelector: { matchLabels: { 'jeffi.io/db-client': 'true' } } },
      ])
      const app = pol('allow-app-db')
      expect(app.podSelector).toEqual({ matchLabels: { app: 'acme-postgres' } })
      expect(app.ingress[0].ports).toEqual([{ protocol: 'TCP', port: 5432 }])
      expect(app.ingress[0].from).toEqual([
        { podSelector: { matchExpressions: [{ key: 'jeffi.io/service', operator: 'In', values: ['controller', 'storefront', 'admin', 'business', 'messaging', 'documents'] }] } },
      ])
    })
    it('the app pods carry the label the policy matches', () => {
      const objs = render()
      for (const n of ['acme-storefront-service', 'acme-messaging-service', 'acme-document-service'])
        expect(['storefront', 'messaging', 'documents']).toContain(byKind(objs, 'Deployment', n)[0].spec.template.metadata.labels['jeffi.io/service'])
    })
    it('a store on RDS keeps the plain isolate', () => {
      const objs = renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts: hosts('acme'), layout: 'services', compute: { ...legacySpecFor('basic'), db: { mode: 'dedicated' as const, class: 'db.t4g.small', storageGb: 20, multiAz: false } } }) as any[]
      expect(byKind(objs, 'NetworkPolicy', 'isolate')[0].spec.podSelector).toEqual({})
      expect(byKind(objs, 'NetworkPolicy', 'allow-app-db')).toHaveLength(0)
    })
  })
})

describe('agent user-data across clouds', () => {
  const base = { nodeName: 't-acme', labels: { 'jeffi.io/tenant': 'acme' }, server: 'https://100.70.1.2:6443' }
  const SM_READ = 'aws secretsmanager get-secret-value'

  it('today: reads the token from Secrets Manager, traced', () => {
    const ud = agentNodeUserData(base)
    expect(ud).toContain('set -euxo pipefail')
    expect(ud).toContain(SM_READ)
    expect(ud).not.toContain('tailscale0')
    expect(ud).not.toContain('--accept-routes')
  })

  it('today: tracing is off before the token or Tailscale key is read', () => {
    const ud = agentNodeUserData({ ...base, dbAgent: true })
    const off = ud.indexOf('set +x\n')
    expect(off).toBeGreaterThan(-1)
    expect(off).toBeLessThan(ud.indexOf('$(sec TS_AUTHKEY)'))
    expect(off).toBeLessThan(ud.indexOf('$(sec K3S_TOKEN)'))
    expect(ud.slice(off)).not.toMatch(/set -\w*x|set -o xtrace/)
  })

  it('over Tailscale: flannel on tailscale0, the Tailscale address, routes accepted', () => {
    const ud = agentNodeUserData({ ...base, overTailscale: true })
    expect(ud).toContain('--advertise-tags tag:server-prod --accept-routes')
    expect(ud).toContain(`'--flannel-iface' 'tailscale0' --node-ip "$TS_IP"`)
    expect(ud).toContain('tailscale ip -4')
    expect(ud).toContain(SM_READ)
    expect(ud).toContain('set -euo pipefail')
    expect(ud).not.toContain('set -eux')
  })

  it('with the secrets written in: no Secrets Manager, no tracing, quoted, unset after use', () => {
    const ud = agentNodeUserData({ ...base, overTailscale: true, dbAgent: true, join: { k3sToken: "K10ab::server:x'y", tsAuthKey: 'tskey-auth-1' } })
    expect(ud).not.toContain('secretsmanager')
    expect(ud).not.toMatch(/set -\w*x/)
    expect(ud).toContain(`K3S_TOKEN='K10ab::server:x'\\''y'`)
    expect(ud).toContain("TSKEY='tskey-auth-1'")
    expect(ud).toContain('K3S_TOKEN="$K3S_TOKEN" sh -s -')
    expect(ud).toContain('unset TSKEY')
    expect(ud).toContain('unset K3S_TOKEN')
    expect(ud.indexOf('jeffi-db-volume')).toBeGreaterThan(-1)
    expect(ud.indexOf('jeffi-db-volume')).toBeLessThan(ud.indexOf('TSKEY='))
  })

  it('the rendered scripts are valid bash', async () => {
    const { execFileSync } = await import('node:child_process')
    for (const spec of [base, { ...base, overTailscale: true }, { ...base, overTailscale: true, dbAgent: true, join: { k3sToken: 't', tsAuthKey: 'k' } }])
      execFileSync('bash', ['-n'], { input: agentNodeUserData(spec) })
  })
})

describe('platform pods', () => {
  it("ask DNS like a store's pods (ndots 2)", () => {
    const k8s = join(__dirname, '../../../../../deploy/k8s')
    const files = [...readdirSync(join(k8s, 'platform')).filter(f => f.endsWith('.yaml')).map(f => `platform/${f}`), 'edge/shared-services.yaml']
    const missing = files.flatMap(f =>
      readFileSync(join(k8s, f), 'utf8')
        .split(/^---$/m)
        .filter(doc => /^kind: Deployment$/m.test(doc) && /image: \S*\/jeffi-stores-/.test(doc))
        .filter(doc => !doc.includes("dnsConfig: { options: [{ name: ndots, value: '2' }] }"))
        .map(doc => `${f} ${doc.match(/name: ([\w-]+)/)?.[1]}`)
    )
    expect(missing).toEqual([])
  })
})
