import { describe, it, expect } from 'vitest'
import { consoleRecord, installJsonConsole, logRecord, setLogIdentity } from '../src/logger'
import { pinoDefaults, redactArgs } from '../src/pino'

setLogIdentity({ service: 'svc', tenant: 'acme' })

describe('log records', () => {
  it('carries level, service and tenant, and redacts message and fields', () => {
    const record = logRecord('warn', 'no SMS to +919876543210', { phone: '+919876543210', attempts: 2, level: 'x' })
    expect(record).toMatchObject({
      level: 'warn',
      service: 'svc',
      tenant: 'acme',
      msg: 'no SMS to [phone]',
      phone: '[redacted]',
      attempts: 2,
      field_level: 'x',
    })
    expect(typeof record.time).toBe('string')
  })

  it('turns console arguments into one record', () => {
    const record = consoleRecord('error', ['send failed for', 'asha@example.com', new Error('boom'), { token: 't' }])
    expect(record).toMatchObject({ msg: 'send failed for [email]', err: { message: 'boom' }, data: { token: '[redacted]' } })
  })

  it("keeps the fields of a line that is already JSON", () => {
    const line = JSON.stringify({ level: 'warn', msg: 'dependency_retry', target: 'razorpay', token: 't' })
    expect(consoleRecord('warn', [line])).toMatchObject({ msg: 'dependency_retry', target: 'razorpay', token: '[redacted]' })
    expect(consoleRecord('warn', ['{not json'])).toMatchObject({ msg: '{not json' })
  })

  it('wraps a console once, writing JSON', () => {
    const lines: string[] = []
    const write = (...args: unknown[]) => void lines.push(String(args[0]))
    const target: Pick<Console, 'debug' | 'log' | 'info' | 'warn' | 'error'> = {
      debug: write, log: write, info: write, warn: write, error: write,
    }
    installJsonConsole(target)
    installJsonConsole(target)
    target.log('hello', 'asha@example.com')
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'info', msg: 'hello [email]' })
  })
})

describe('pino options', () => {
  const options = pinoDefaults(
    { serializers: { req: (r: { url: string }) => ({ method: 'GET', url: r.url }) } },
    (e: Error) => ({ type: e.name, message: e.message })
  )

  it('labels levels, names the service and mixes in the tenant', () => {
    expect(options.formatters.level('info')).toEqual({ level: 'info' })
    expect(options.base.service).toBe('svc')
    expect(options.mixin()).toMatchObject({ tenant: 'acme' })
  })

  it('redacts logged objects, request urls and errors', () => {
    expect(options.formatters.log({ apiKey: 'k', n: 1 })).toEqual({ apiKey: '[redacted]', n: 1 })
    const req = { url: '/t/invoice/abc123', routeOptions: { url: '/t/:app/:token' } }
    expect(options.serializers.req(req).url).toBe('/t/invoice/[redacted]')
    expect(options.serializers.err(new Error('no asha@example.com')).message).toBe('no [email]')
  })

  it('redacts message strings, including the one taken from a bare error', () => {
    const args: unknown[] = [new Error('no asha@example.com')]
    redactArgs(args)
    expect(args[1]).toBe('no [email]')
  })
})
