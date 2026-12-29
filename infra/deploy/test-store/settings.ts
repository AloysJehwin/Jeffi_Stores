/* eslint-disable no-console */
// The test stores' settings, from what live uses: its store renderer (renderTenantWorkload), its controller manifest
// and its edge rules, turned into one env file per service and Traefik's route file (README.md). The store abroad's
// files go to abroad/. Runs in the tools container on the box. Secrets are made once and kept in the test Key Vault,
// under live's names.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseAllDocuments } from 'yaml'
import { PRESETS } from '@/lib/compute/presets'
import type { K8sObject } from '@/lib/k8s/client'
import { EDGE_NS, hostMatch, PRIORITY_BAND, trafficRoutes } from '@/lib/k8s/traefik-routes'
import { renderTenantWorkload } from '@/lib/k8s/tenant-workload'
import { isSecretError, secrets } from '@/lib/secrets/index.mjs'
import { tenantHostnames } from '@controller/lib/provisioning/steps'
import { getOrCreateTenantDbAppPassword, getOrCreateTenantDbPassword } from '@controller/lib/provisioning/tenant-db-secret'

type Env = Record<string, string>
type EnvVar = { name: string; value?: string; valueFrom?: { secretKeyRef?: { name: string; key: string; optional?: boolean } } }

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set`)
  return v
}
const SLUG = need('SLUG')
const ABROAD = `${SLUG}-de` // compose.yml's names for it; test-store.sh gives the same one to stores.ts
const ROOT = need('ROOT_DOMAIN')
const SCHEME = need('SCHEME')
const OUT = need('OUT')
const PLAN = 'enterprise'
const PRESET = PRESETS.large.spec // the plan's smallest size on live
const CA = '/run/test-store/ca.pem'
const REPO = path.join(__dirname, '../../..')
const url = (host: string) => `${SCHEME}://${host}`
// The platform's own controller, beside the store's admin. Its owners are the store's and the team's (provision.ts).
const CONTROLLER_HOST = `controller-${SLUG}.${ROOT}`
const OWNER_EMAIL = process.env.OWNER_EMAIL || 'owner@example.com'
// The team's own sign-in here, beside the made-up owner: an owner of the store, and the controller's administrator.
// runner@example.com is the Razer runner's made-up member (infra/scripts/razer), also an approved business buyer (provision.ts).
// The first is the one the owner's certificate signs in to the controller.
const TEAM = ['admin@jeffistores.in', 'runner@example.com']

const cloud = {
  role: need('AWS_ROLE_ARN'), media: need('MEDIA_BUCKET'), private: need('PRIVATE_BUCKET'), cdn: need('CDN_URL'), vault: need('AZURE_KEY_VAULT_NAME'),
}
// Code that finds one of these unset falls back to production's, so nothing starts without the test ones.
for (const [k, v] of Object.entries({ ...cloud, role: cloud.role.split(':role/')[1] ?? '', cdn: '' }))
  if (k !== 'cdn' && !v.startsWith('jeffi-test-')) throw new Error(`${k} "${v}" is not the test store's`)
// On its public address live's edge holds the TLS and passes on the visitor's client certificate (infra/deploy/k8s/platform/
// 49-test-store.yaml). On localhost the owner's certificate stands in for it (provision.ts).
const PUBLIC = SCHEME === 'https'

const hex = () => crypto.randomBytes(32).toString('hex')

async function secretBlobs(): Promise<{ redis: string; app: string }> {
  const store = secrets()
  const read = async (name: string) => {
    try {
      return await store.get(name)
    } catch (e) {
      if (isSecretError(e, 'NotFound')) return null
      throw e
    }
  }
  const app = (await read('pg-jeffi-app-password')) ?? (await store.create('pg-jeffi-app-password', hex()))
  const platform = JSON.parse((await read('jeffi/production')) ?? '{}') as Env
  const generated = [
    'JWT_SECRET', 'AUTH_SECRET', 'CRON_SECRET', 'SERVICE_AUTH_SECRET', 'MFA_ENCRYPTION_KEY', 'RECOVERY_CODE_PEPPER', 'CHECKOUT_INTENT_SECRET',
    'FEED_SECRET', 'SHORT_LINK_SECRET', 'ADMIN_GATEWAY_SECRET', 'TENANT_CA_ENC_KEY', 'SOCIAL_TOKEN_ENC_KEY', 'REDIS_PASSWORD',
  ]
  for (const k of generated) platform[k] ||= hex()
  platform.DATABASE_URL = `postgresql://jeffi_app:${app}@platform-db:5432/jeffi_stores`
  const { MESSAGING, DOCUMENTS } = { MESSAGING: 'MESSAGING_DATABASE_URL', DOCUMENTS: 'DOCUMENTS_DATABASE_URL' }
  const pick = (keys: string[]) => Object.fromEntries(keys.filter(k => platform[k]).map(k => [k, platform[k]]))
  const shared = pick(['DATABASE_URL', 'SERVICE_AUTH_SECRET', 'SOCIAL_TOKEN_ENC_KEY', 'SHORT_LINK_SECRET'])
  // The store's pods get the platform's keys less those only the controller reads, as store-secret.sh does for live.
  const excluded = fs.readFileSync(path.join(REPO, 'infra/deploy/k8s/bootstrap/store-secret-exclude.txt'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  const platformOnly = (k: string) => excluded.some(x => (x.endsWith('*') ? k.startsWith(x.slice(0, -1)) : k === x))
  const blobs: Record<string, Env> = {
    'jeffi/production': platform,
    'jeffi/store': Object.fromEntries(Object.entries(platform).filter(([k]) => !platformOnly(k))),
    'jeffi/messaging/production': { ...shared, [MESSAGING]: platform.DATABASE_URL },
    'jeffi/documents/production': { ...shared, [DOCUMENTS]: platform.DATABASE_URL },
  }
  for (const [name, values] of Object.entries(blobs)) {
    const next = JSON.stringify(values)
    if ((await read(name)) === next) continue
    await store.put(name, next)
    console.log(`vault: ${name} written (${Object.keys(values).length} keys)`)
  }
  return { redis: platform.REDIS_PASSWORD, app }
}

/** A container's env as plain values: secret references resolved, `$(NAME)` expanded, traces off. */
function flatten(vars: EnvVar[], refs: Record<string, string>): Env {
  const out: Env = {}
  for (const v of vars) {
    if (v.name.startsWith('OTEL_')) continue
    const ref = v.valueFrom?.secretKeyRef
    if (ref) {
      const found = refs[`${ref.name}/${ref.key}`]
      if (found) out[v.name] = found
      else if (!ref.optional) throw new Error(`${v.name}: no value for secret ${ref.name}/${ref.key}`)
      continue
    }
    out[v.name] = (v.value ?? '').replace(/\$\(([A-Z0-9_]+)\)/g, (m, n) => out[n] ?? m)
  }
  return out
}

// On every service, over whatever the manifests and the vault say.
const testEnv = (service: string, slug = SLUG): Env => ({
  OTEL_SDK_DISABLED: 'true',
  OTEL_SERVICE_NAME: `test-${service}`,
  // Who it is in each cloud (cloud.sh): its own buckets, CDN and vault, and nothing else.
  AWS_REGION: 'us-east-1', AWS_ROLE_ARN: cloud.role, AWS_WEB_IDENTITY_TOKEN_FILE: '/run/tokens/aws',
  AWS_STS_REGIONAL_ENDPOINTS: 'regional', AWS_ROLE_SESSION_NAME: `test-${service}`,
  SECRETS_BACKEND: 'keyvault', AZURE_KEY_VAULT_NAME: cloud.vault, AZURE_TENANT_ID: need('AZURE_TENANT_ID'),
  AZURE_CLIENT_ID: need('AZURE_CLIENT_ID'), AZURE_FEDERATED_TOKEN_FILE: '/run/tokens/azure',
  S3_BUCKET_NAME: cloud.media, CLOUDFRONT_URL: cloud.cdn, MEDIA_CDN_URL: cloud.cdn,
  VAULT_S3_BUCKET: cloud.private, DOCUMENTS_BUCKET: cloud.private, PLATFORM_S3_BUCKET: cloud.private,
  // Where it lives.
  PLATFORM_DOMAIN: ROOT, PLATFORM_ROOT_DOMAIN: ROOT, PUBLIC_BASE_URL: url(`public.${ROOT}`),
  APP_URL: url(`${slug}.${ROOT}`), NEXT_PUBLIC_BASE_URL: url(`${slug}.${ROOT}`), ADMIN_BASE_URL: url(`admin-${slug}.${ROOT}`),
  CONTROLLER_PUBLIC_URL: url(CONTROLLER_HOST), CONTROLLER_OWNER_EMAILS: [OWNER_EMAIL, ...TEAM].join(','),
  // Every store on live signs in under .jeffistores.in; these keep their cookies to their own names.
  ...(PUBLIC ? { COOKIE_DOMAIN: `${slug}.${ROOT}` } : {}),
  // Mail goes to the mailbox container, which answers as Amazon's mail server with a certificate of the box's CA.
  NODE_EXTRA_CA_CERTS: CA, SES_SMTP_USER: 'test', SES_SMTP_PASSWORD: 'test', ADMIN_EMAIL: 'platform@example.com', ECOM_FROM_EMAIL: 'platform@example.com',
  // Nothing it does may reach a customer, a marketplace or a cloud account.
  SMS_DISABLED: 'true', WHATSAPP_DISABLED: 'true', AMAZON_PUSH_DISABLED: 'true', GMC_PUSH_DISABLED: 'true', ADSENSE_DISABLED: 'true',
  NUMBERS_FAKE: 'true', DOMAIN_FAKE_OP_SECONDS: '5', IN_PROCESS_CRON: 'false', POOL_AUTOSCALE_ENABLED: 'false',
  SHOWCASE_CUSTOM_DESIGN: 'off',
  GIT_SHA: process.env.SHA ?? '',
})

const manifests = (file: string) =>
  parseAllDocuments(fs.readFileSync(path.join(REPO, 'infra/deploy/k8s/platform', file), 'utf8')).map(d => d.toJS() as any).filter(Boolean)
const container = (o: any) => o.spec.template.spec.containers[0]

/** Live's IngressRoutes and jeffi-edge middlewares as a Traefik file-provider config. */
function edgeConfig(objs: K8sObject[]) {
  const edge = manifests('30-edge.yaml').filter(o => o.metadata?.namespace === EDGE_NS)
  const middlewares = Object.fromEntries(
    edge.filter(o => o.kind === 'Middleware').map(o => [
      o.metadata.name,
      o.spec.chain ? { chain: { middlewares: o.spec.chain.middlewares.map((m: { name: string }) => m.name) } } : o.spec,
    ])
  )
  const routers: Record<string, unknown> = {}
  const services: Record<string, unknown> = {}
  for (const r of objs.filter(o => o.kind === 'IngressRoute')) {
    const routes = (r as any).spec.routes as { match: string; priority?: number; middlewares?: { name: string }[]; services: { name: string; port: number }[] }[]
    routes.forEach((route, i) => {
      const { name, port } = route.services[0]
      const used = (route.middlewares ?? []).map(m => m.name).filter(m => !PUBLIC || !m.endsWith('-client-cert'))
      for (const m of used) if (!middlewares[m]) throw new Error(`30-edge.yaml has no middleware ${m}`)
      services[name] = { loadBalancer: { servers: [{ url: `http://${name}:${port}` }], serversTransport: 'backend' } }
      // Each store's routes have the same names, in a namespace of its own.
      routers[`${r.metadata.namespace ?? 'platform'}-${r.metadata.name}-${i}`] = { rule: route.match, entryPoints: ['web'], service: name, middlewares: used, ...(route.priority ? { priority: route.priority } : {}) }
    })
  }
  const transport = edge.find(o => o.kind === 'ServersTransport')
  if (!transport) throw new Error('30-edge.yaml has no ServersTransport')
  delete middlewares['pass-client-cert'] // provision.ts writes this one, with the owner's certificate in it
  return { http: { routers, services, middlewares, serversTransports: { backend: transport.spec } } }
}

/** The routes live gives controller.<root> (infra/deploy/k8s/gen-routes.ts), on the box's controller host. */
function controllerRoutes(): K8sObject {
  const app = (name: string) => ({ name, port: 3000 })
  const routes = trafficRoutes({
    groups: [{ classes: ['platform-controller'], match: hostMatch([CONTROLLER_HOST]) }],
    backends: { controller: app('controller'), storefront: app(`${SLUG}-storefront-service`), admin: app(`${SLUG}-admin-service`), business: app(`${SLUG}-business-service`) },
    middlewares: [{ name: 'strip-client-cert', namespace: EDGE_NS }, { name: 'pass-client-cert', namespace: EDGE_NS }],
    band: PRIORITY_BAND.named,
  })
  return { apiVersion: 'traefik.io/v1alpha1', kind: 'IngressRoute', metadata: { name: 'test-controller' }, spec: { routes } } as K8sObject
}

function write(file: string, text: string) {
  const to = path.join(OUT, file)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(`${to}.new`, text, { mode: 0o600 })
  fs.renameSync(`${to}.new`, to)
}
const writeEnv = (service: string, env: Env) => {
  const bad = Object.keys(env).find(k => /[\r\n]/.test(env[k]))
  if (bad) throw new Error(`${service}: ${bad} spans lines`)
  write(`${service}.env`, Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(''))
}

/** One store's objects as live renders them, with its services' env files written under `dir`. Each has its own Redis. */
async function renderStore(slug: string, dir: string, redis: { password: string; host: string }): Promise<K8sObject[]> {
  const dbPassword = await getOrCreateTenantDbPassword(slug)
  const refs = { 'redis/password': redis.password, [`${slug}-postgres/app-password`]: await getOrCreateTenantDbAppPassword(slug) }
  const objs = renderTenantWorkload({
    slug, plan: PLAN, hosts: tenantHostnames(slug, PLAN), layout: 'services', compute: { ...PRESET, layout: 'services' },
    platform: { secrets: 'secretsmanager', dbIamAuth: false, dbSsl: 'verify', dbSslCa: CA },
  })
  // compose.yml's services, by the Deployment each stands for. A new one in live must be added there by hand.
  const services: Record<string, string> = {
    [`${slug}-storefront-service`]: 'storefront', [`${slug}-admin-service`]: 'admin', [`${slug}-business-service`]: 'business',
    [`${slug}-messaging-service`]: 'messaging', [`${slug}-document-service`]: 'documents', redis: 'redis', [`${slug}-postgres`]: 'store-db',
  }
  const deployments = objs.filter(o => o.kind === 'Deployment')
  const unknown = deployments.map(d => d.metadata.name).filter(n => !services[n])
  const missing = Object.keys(services).filter(n => !deployments.some(d => d.metadata.name === n))
  if (unknown.length || missing.length) throw new Error(`live's store no longer matches compose.yml: new ${unknown.join(', ') || '-'}; gone ${missing.join(', ') || '-'}`)

  for (const d of deployments) {
    const service = services[d.metadata.name]
    if (service === 'redis' || service === 'store-db') continue // compose.yml runs these itself
    const env = flatten(container(d).env, refs)
    if (env.REDIS_URL) env.REDIS_URL = env.REDIS_URL.replace('@redis:', `@${redis.host}:`)
    writeEnv(`${dir}${service}`, { ...env, ...testEnv(service, slug) })
  }
  writeEnv(`${dir}store-db`, { POSTGRES_USER: 'jeffi', POSTGRES_PASSWORD: dbPassword, POSTGRES_DB: 'jeffi_stores' })
  console.log(`settings for ${slug}.${ROOT}: ${Object.values(services).join(', ')}, ${objs.filter(o => o.kind === 'IngressRoute').length} route sets`)
  return objs
}

async function main() {
  const { redis, app } = await secretBlobs()
  const objs = [
    ...(await renderStore(SLUG, '', { password: redis, host: 'redis' })),
    ...(await renderStore(ABROAD, 'abroad/', { password: redis, host: 'redis-abroad' })),
  ]
  const controller = manifests('40-controller-service.yaml').find(o => o.kind === 'Deployment')
  writeEnv('controller', {
    ...flatten(container(controller).env, { 'redis/password': redis }),
    ...testEnv('controller'),
    DB_IAM_AUTH: 'false', RDS_IAM_AUTH: 'false', CONTROL_PLANE_IAM_AUTH: 'false', DB_SSL: 'verify', DB_SSL_CA: CA,
    MESSAGING_URL: `http://${SLUG}-messaging-service:3101`, DOCUMENTS_URL: `http://${SLUG}-document-service:3102`,
    // There is no flagship store here: its share of a scheduled job fails at once and the test store's runs.
    CRON_FLAGSHIP_BASE: 'http://127.0.0.1:9', CRON_HOST: ROOT,
    // Open here whatever live's manifest says: this is where they are tried.
    INTL_SIGNUPS_ENABLED: 'true',
  })
  writeEnv('redis', { REDIS_PASSWORD: redis })
  write('app-db.pw', app)
  write('routes/store.yml', JSON.stringify(edgeConfig([...objs, controllerRoutes()]), null, 1))
  console.log(`settings for ${CONTROLLER_HOST}`)
}

main().catch(e => {
  console.error('settings failed:', e?.message || e)
  process.exit(1)
})
