// Fastify logs through pino: every pino logger gets service, trace ids, tenant and redaction.
import { hostname } from 'node:os'
import { logContext, logIdentity } from './logger'
import { redactField, redactRoute, redactString, redactUrl, redactValue } from './redact'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Serializer = (value: any) => any

/** Message strings, including the message pino would copy from a bare Error. */
export function redactArgs(args: unknown[]): void {
  if (args[0] instanceof Error && args[1] === undefined) args[1] = args[0].message
  for (let i = 0; i < args.length; i++) {
    if (typeof args[i] === 'string') args[i] = redactString(args[i] as string)
  }
}

/** The merged object, leaving req/res/err for their serializers. */
export function redactLogObject(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, k === 'req' || k === 'res' || k === 'err' ? v : redactField(k, v)])
  )
}

export function pinoDefaults(opts: any, stdErr: Serializer): any {
  const serializers = { ...opts.serializers }
  const err: Serializer = serializers.err ?? stdErr
  const req: Serializer | undefined = serializers.req
  const userLog: Serializer | undefined = opts.formatters?.log
  return {
    ...opts,
    ...(opts.base === null ? {} : { base: { service: logIdentity().service, ...(opts.base ?? { hostname: hostname() }) } }),
    formatters: {
      level: (label: string) => ({ level: label }),
      ...opts.formatters,
      log: (obj: Record<string, unknown>) => redactLogObject(userLog ? userLog(obj) : obj),
    },
    mixin: (...args: any[]) => ({ ...logContext(), ...opts.mixin?.(...args) }),
    serializers: {
      ...serializers,
      err: (value: any) => redactValue({ ...err(value) }),
      ...(req
        ? {
            req: (value: any) => {
              const out = req(value)
              return out?.url ? { ...out, url: redactUrl(redactRoute(out.url, value?.routeOptions?.url)) } : out
            },
          }
        : {}),
    },
    hooks: {
      ...opts.hooks,
      logMethod(this: any, args: unknown[], method: (...a: unknown[]) => void, level: number) {
        redactArgs(args)
        if (opts.hooks?.logMethod) return opts.hooks.logMethod.call(this, args, method, level)
        return method.apply(this, args)
      },
    },
  }
}

export function wrapPino(pino: any): any {
  const wrapped: any = (opts?: any, stream?: any) => {
    // pino(destination) form.
    if (typeof opts?.write === 'function') return pino(pinoDefaults({}, pino.stdSerializers.err), opts)
    return pino(pinoDefaults(opts ?? {}, pino.stdSerializers.err), stream)
  }
  Object.assign(wrapped, pino)
  wrapped.default = wrapped
  wrapped.pino = wrapped
  return wrapped
}

export function patchPino(load: NodeJS.Require): void {
  const { Hook } = load('require-in-the-middle')
  new Hook(['pino'], { internals: false }, (exports: unknown) => wrapPino(exports))
}
