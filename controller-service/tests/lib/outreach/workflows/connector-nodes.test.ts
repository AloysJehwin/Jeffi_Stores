import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ sent: [] as { opts: any; body: string }[], status: 200, text: 'ok', fail: null as Error | null }))
vi.mock('node:https', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    default: {
      request: (opts: any, cb: (r: any) => void) => {
        const req: any = new EventEmitter()
        const call = { opts, body: '' }
        net.sent.push(call)
        req.write = (b: string) => { call.body += b }
        req.destroy = () => {}
        req.end = () =>
          queueMicrotask(() => {
            if (net.fail) return req.emit('error', net.fail)
            const res: any = new EventEmitter()
            res.statusCode = net.status
            res.destroy = () => {}
            cb(res)
            res.emit('data', Buffer.from(net.text))
            res.emit('close')
          })
        return req
      },
    },
  }
})
vi.mock('@controller/lib/outreach/db', () => ({}))

import { CONNECTOR_EXECUTORS } from '@controller/lib/outreach/workflows/nodes/connectors'
import { CONNECTOR_NODES } from '@controller/lib/outreach/workflows/node-manifest/connectors'
import { RunLogger, withRunLog } from '@controller/lib/outreach/workflows/run-log'
import { DRY } from '@controller/lib/outreach/workflows/library/dry'
import { CHECKS } from '@controller/lib/outreach/workflows/library/checks'
import { hooksOf } from '@controller/lib/outreach/workflows/library/hooks'

const SLACK = 'https://hooks.slack.com/services/T0001/B0002/slackSecretPart9'
const DISCORD = 'https://discord.com/api/webhooks/123456789/discordSecretToken9'
const TEAMS_OLD = 'https://acme.webhook.office.com/webhookb2/teamsSecretPart9'
const TEAMS_FLOW = 'https://prod-12.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=teamsFlowSig9'
const TOKEN = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi'

const ctx = (config: Record<string, unknown>) => ({ config, node: { id: 'n1', type: 'x', config: {}, position: { x: 0, y: 0 } }, workflow: { id: 'w1', slug: 's' }, run: { id: 'r1', is_test: false }, signal: undefined }) as any
const run = (type: string, config: Record<string, unknown>): Promise<any> => CONNECTOR_EXECUTORS[type].execute(ctx(config))
const sentJson = (i = 0) => JSON.parse(net.sent[i].body)

beforeEach(() => {
  net.sent.length = 0
  net.status = 200
  net.text = 'ok'
  net.fail = null
})
afterEach(() => vi.unstubAllEnvs())

// The webhook and bot connectors; the HTTP Request node sits in the same table.
const CHAT = Object.fromEntries(Object.entries(CONNECTOR_NODES).filter(([t]) => t !== 'http.request'))

describe('manifest', () => {
  it('has the five connectors with the agreed defaults and exits', () => {
    expect(Object.keys(CHAT)).toEqual(['slack.message', 'discord.message', 'teams.message', 'telegram.message', 'sheets.append'])
    for (const spec of Object.values(CHAT)) {
      expect(spec.category).toBe('integration')
      expect(spec.ports).toEqual(['ok', 'error'])
      expect((spec.outputs ?? []).map(o => o.key)).toEqual(['ok', 'status', 'error'])
    }
    const def = (t: string, k: string) => CONNECTOR_NODES[t].fields.find(f => f.key === k)?.default
    expect(def('slack.message', 'webhook')).toBe('{{secrets.SLACK_WEBHOOK_URL}}')
    expect(def('discord.message', 'webhook')).toBe('{{secrets.DISCORD_WEBHOOK_URL}}')
    expect(def('teams.message', 'webhook')).toBe('{{secrets.TEAMS_WEBHOOK_URL}}')
    expect(def('telegram.message', 'botToken')).toBe('{{secrets.TELEGRAM_BOT_TOKEN}}')
    expect(def('sheets.append', 'credentials')).toBe('{{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}')
    expect(def('sheets.append', 'sheet')).toBe('Sheet1')
  })

  it('keeps secrets unrendered and describes the post in a dry run', () => {
    for (const t of Object.keys(CHAT)) {
      expect(hooksOf(t)).toMatchObject({ keepSecrets: true, sendsWithoutPhone: true })
      expect(typeof DRY[t]).toBe('function')
    }
  })
})

describe('chat apps: request shape', () => {
  it('slack posts {text} to the webhook', async () => {
    const r = await run('slack.message', { webhook: SLACK, text: 'New lead' })
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, status: 200 } })
    expect(net.sent[0].opts).toMatchObject({ method: 'POST', hostname: 'hooks.slack.com', path: '/services/T0001/B0002/slackSecretPart9' })
    expect(sentJson()).toEqual({ text: 'New lead' })
  })

  it('discord posts {content}, cut to 2000 characters', async () => {
    await run('discord.message', { webhook: DISCORD, text: 'x'.repeat(2500) })
    expect(net.sent[0].opts).toMatchObject({ hostname: 'discord.com', path: '/api/webhooks/123456789/discordSecretToken9' })
    expect(sentJson().content).toHaveLength(2000)
  })

  it('teams sends a MessageCard to a connector URL and an Adaptive Card to a workflow URL', async () => {
    await run('teams.message', { webhook: TEAMS_OLD, title: 'Lead', text: 'New lead' })
    expect(sentJson(0)).toMatchObject({ '@type': 'MessageCard', title: 'Lead', text: 'New lead', summary: 'Lead' })
    await run('teams.message', { webhook: TEAMS_FLOW, title: 'Lead', text: 'New lead' })
    expect(net.sent[1].opts.hostname).toBe('prod-12.westus.logic.azure.com')
    expect(net.sent[1].opts.path).toContain('?sig=teamsFlowSig9')
    const card = sentJson(1)
    expect(card.type).toBe('message')
    expect(card.attachments[0]).toMatchObject({ contentType: 'application/vnd.microsoft.card.adaptive' })
    expect(card.attachments[0].content.body.map((b: any) => b.text)).toEqual(['Lead', 'New lead'])
  })

  it('telegram posts chat_id and text to the bot API', async () => {
    await run('telegram.message', { botToken: TOKEN, chatId: '-1001234567890', text: 'New lead' })
    expect(net.sent[0].opts).toMatchObject({ hostname: 'api.telegram.org', path: `/bot${TOKEN}/sendMessage` })
    expect(sentJson()).toEqual({ chat_id: '-1001234567890', text: 'New lead' })
  })

  it('resolves {{secrets.NAME}} from WORKFLOW_SECRET_NAME at send time', async () => {
    vi.stubEnv('WORKFLOW_SECRET_SLACK_WEBHOOK_URL', SLACK)
    const r = await run('slack.message', { webhook: '{{secrets.SLACK_WEBHOOK_URL}}', text: 'hi' })
    expect(r.port).toBe('ok')
    expect(net.sent[0].opts.hostname).toBe('hooks.slack.com')
  })

  it('never puts a secret reference in the message text', async () => {
    await run('slack.message', { webhook: SLACK, text: 'key {{secrets.OTHER}} here' })
    expect(sentJson().text).toBe('key  here')
  })
})

describe('chat apps: refusals', () => {
  const refused = (r: any, code: string) => expect(r).toMatchObject({ kind: 'next', port: 'error', output: { ok: false, error: code } })

  it.each([
    ['slack.message', 'http://hooks.slack.com/services/a/b/c'],
    ['slack.message', 'https://evil.example.com/services/a/b/c'],
    ['slack.message', 'https://hooks.slack.com.evil.example/services/a'],
    ['slack.message', 'https://hooks.slack.com/other/path'],
    ['discord.message', 'https://discord.com/not-a-webhook/1/2'],
    ['discord.message', 'https://evil.example.com/api/webhooks/1/2'],
    ['teams.message', 'https://evilwebhook.office.com/x'],
    ['teams.message', 'https://webhook.office.com.evil.example/x'],
    ['teams.message', 'https://169.254.169.254/latest'],
  ])('%s refuses %s without sending', async (type, webhook) => {
    refused(await run(type, { webhook, text: 'hi' }), 'host_not_allowed')
    expect(net.sent).toHaveLength(0)
  })

  it('refuses a malformed bot token and a missing chat id', async () => {
    refused(await run('telegram.message', { botToken: 'abc/../x', chatId: '1', text: 'hi' }), 'bad_token')
    refused(await run('telegram.message', { botToken: TOKEN, chatId: '', text: 'hi' }), 'chat_id_required')
    expect(net.sent).toHaveLength(0)
  })

  it('fails a missing secret with missing_secret:NAME', async () => {
    refused(await run('slack.message', { webhook: '{{secrets.SLACK_WEBHOOK_URL}}', text: 'hi' }), 'missing_secret:SLACK_WEBHOOK_URL')
    refused(await run('telegram.message', { botToken: '{{secrets.TELEGRAM_BOT_TOKEN}}', chatId: '1', text: 'hi' }), 'missing_secret:TELEGRAM_BOT_TOKEN')
    expect(net.sent).toHaveLength(0)
  })

  it('needs a message and somewhere to send it', async () => {
    refused(await run('slack.message', { webhook: SLACK, text: '  ' }), 'text_required')
    refused(await run('slack.message', { webhook: '', text: 'hi' }), 'webhook_required')
    refused(await run('slack.message', { webhook: { a: 1 }, text: { b: 2 } }), 'text_required')
  })

  it('takes the error exit with the status for a non-2xx answer', async () => {
    net.status = 404
    net.text = 'no_service'
    const r = await run('slack.message', { webhook: SLACK, text: 'hi' })
    expect(r).toEqual({ kind: 'next', port: 'error', output: { ok: false, status: 404, error: 'http_404: no_service' } })
  })

  it('takes the error exit when the connection fails', async () => {
    net.fail = new Error('connect ECONNREFUSED')
    const r = await run('discord.message', { webhook: DISCORD, text: 'hi' })
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'connect ECONNREFUSED' } })
  })
})

describe('secrets never leave the node', () => {
  it('scrubs the webhook, its path and the token from outputs, errors and run logs', async () => {
    vi.stubEnv('WORKFLOW_SECRET_SLACK_WEBHOOK_URL', SLACK)
    vi.stubEnv('WORKFLOW_SECRET_TELEGRAM_BOT_TOKEN', TOKEN)
    net.status = 400
    net.text = `bad request for ${SLACK} and /services/T0001/B0002/slackSecretPart9 and bot${TOKEN}`
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const results = await withRunLog(log, async () => [
      await run('slack.message', { webhook: '{{secrets.SLACK_WEBHOOK_URL}}', text: 'hi' }),
      await run('telegram.message', { botToken: '{{secrets.TELEGRAM_BOT_TOKEN}}', chatId: '1', text: 'hi' }),
    ])
    const seen = JSON.stringify([results, add.mock.calls])
    for (const s of [SLACK, 'slackSecretPart9', TOKEN, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) expect(seen).not.toContain(s)
    expect(log.secretValues).toEqual(expect.arrayContaining([SLACK, TOKEN]))
    expect(add.mock.calls[0][0]).toMatchObject({ kind: 'http', level: 'error' })
  })

  it('a pasted literal URL is scrubbed too, and the log names only the host', async () => {
    net.status = 500
    net.text = `oops ${DISCORD}`
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const r = await withRunLog(log, () => run('discord.message', { webhook: DISCORD, text: 'hi' }))
    expect(JSON.stringify([r, add.mock.calls])).not.toContain('discordSecretToken9')
    expect(add.mock.calls[0][0].data).toMatchObject({ host: 'discord.com', status: 500 })
  })
})

describe('dry run, checks and test runs', () => {
  const dctx = (config: Record<string, unknown>) => ({ config, contact: { phone: '' } }) as any

  it('describes the target by secret name or host and the message; no secret value, no path', () => {
    expect(DRY['slack.message'](dctx({ webhook: '{{secrets.SLACK_WEBHOOK_URL}}', text: 'hi' }))).toEqual({ channel: 'slack', webhook: '{{secrets.SLACK_WEBHOOK_URL}}', text: 'hi' })
    const pasted = JSON.stringify(DRY['discord.message'](dctx({ webhook: DISCORD, text: 'hi' })))
    expect(pasted).toContain('discord.com')
    expect(pasted).not.toContain('discordSecretToken9')
    const tg = JSON.stringify(DRY['telegram.message'](dctx({ botToken: TOKEN, chatId: '1', text: 'hi' })))
    expect(tg).not.toContain('ABCDEFGHIJ')
    expect(DRY['teams.message'](dctx({ webhook: '{{secrets.TEAMS_WEBHOOK_URL}}', title: 'T', text: 'hi' }))).toMatchObject({ title: 'T' })
  })

  const check = (type: string, config: Record<string, unknown>) => CHECKS[type]({ id: 'n', type, config, position: { x: 0, y: 0 } } as any, {} as any)

  it('accepts a secret reference, errors on a wrong host, warns on a pasted URL or token', () => {
    expect(check('slack.message', { webhook: '{{secrets.SLACK_WEBHOOK_URL}}' })).toEqual([])
    expect(check('slack.message', { webhook: 'https://evil.example.com/x' })).toEqual([expect.objectContaining({ level: 'error', field: 'webhook' })])
    expect(check('discord.message', { webhook: '{{trigger.data.url}}' })).toEqual([expect.objectContaining({ level: 'error', field: 'webhook' })])
    const warn = check('teams.message', { webhook: TEAMS_OLD })
    expect(warn).toEqual([expect.objectContaining({ level: 'warning', field: 'webhook', message: expect.stringContaining('{{secrets.TEAMS_WEBHOOK_URL}}') })])
    expect(check('telegram.message', { botToken: TOKEN })).toEqual([expect.objectContaining({ level: 'warning', field: 'botToken' })])
    expect(check('sheets.append', { credentials: '{"a":1}', spreadsheetId: 'short', values: {} }).map(c => `${c.level}:${c.field}`).sort()).toEqual(['error:spreadsheetId', 'error:values', 'warning:credentials'])
  })

  it('posts on a live test run (staff channels, not customers)', async () => {
    const c = ctx({ webhook: SLACK, text: 'test' })
    c.run.is_test = true
    expect((await CONNECTOR_EXECUTORS['slack.message'].execute(c) as any).port).toBe('ok')
    expect(net.sent).toHaveLength(1)
  })
})
