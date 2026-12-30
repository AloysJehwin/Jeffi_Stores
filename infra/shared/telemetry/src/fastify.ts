// Fastify announces each new app on a diagnostics channel, so its routes are named without touching server.ts.
import { subscribe } from 'node:diagnostics_channel'
import { context, trace } from '@opentelemetry/api'
import { getRPCMetadata, RPCType } from '@opentelemetry/core'
import { setTenant } from './context'
import { redactRoute, redactString } from './redact'

interface Req {
  method: string
  url: string
  routeOptions?: { url?: string }
  claims?: { tenantSlug?: string; tenantId?: string }
  key?: { tenant_slug?: string | null }
}
type Done = () => void
interface App {
  addHook(name: string, hook: (...args: never[]) => void): unknown
}

export function addTelemetryHooks(app: App): void {
  app.addHook('onRequest', ((req: Req, _reply: unknown, done: Done) => {
    const route = req.routeOptions?.url
    const rpc = getRPCMetadata(context.active())
    if (route && rpc?.type === RPCType.HTTP) {
      rpc.route = route
      rpc.span.setAttribute('http.route', route)
      rpc.span.updateName(`${req.method} ${route}`)
      const url = redactRoute(req.url, route)
      if (url !== req.url) {
        for (const key of ['http.target', 'http.url']) rpc.span.setAttribute(key, url)
        rpc.span.setAttribute('url.path', url.split('?')[0])
      }
    }
    done()
  }) as never)
  // preHandler: the services' own onRequest auth has filled the claims by now.
  app.addHook('preHandler', ((req: Req, _reply: unknown, done: Done) => {
    const tenant = req.claims?.tenantSlug || req.claims?.tenantId || req.key?.tenant_slug
    if (tenant) setTenant(tenant)
    done()
  }) as never)
  app.addHook('onError', ((_req: Req, _reply: unknown, error: Error & { statusCode?: number; status?: number }, done: Done) => {
    const status = error.statusCode ?? error.status
    if (!status || status >= 500) {
      trace.getActiveSpan()?.recordException({ name: error.name, message: redactString(String(error.message)) })
    }
    done()
  }) as never)
}

export function instrumentFastify(): void {
  subscribe('fastify.initialization', message => addTelemetryHooks((message as { fastify: App }).fastify))
}
