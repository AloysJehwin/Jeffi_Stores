// @vitest-environment node
//
// DB-backed (jeffi_test): the team's Slack connection on real SQL, with Slack's answers made up: nothing leaves the test.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.hoisted(() => {
  process.env.SOCIAL_TOKEN_ENC_KEY = '11'.repeat(32)
})

// Put together here, so nothing in the file looks like a real key.
const TOKEN = ['xoxb', '1'.repeat(10), '2'.repeat(10), 'a'.repeat(16)].join('-')

describe.skipIf(!API_DB_ENABLED)("the team's Slack connection (real DB)", () => {
  let db: typeof import('@/lib/shared/db')
  let slack: typeof import('@controller/lib/slack/connection')
  const me = { userId: crypto.randomUUID(), email: 'asha@example.com', name: 'Asha', role: 'administrator' } as any
  const req = new Request('https://controller.example/api', { headers: { host: 'controller.example' } })
  const calls: { method: string; auth: string | null; body: any; query: URLSearchParams }[] = []
  let team = { ok: true, team: 'Jeffi team', team_id: 'T1', user: 'jeffi_controller' } as any
  let post: any = { ok: true, channel: 'C0000002', ts: '1.2' }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    slack = await import('@controller/lib/slack/connection')
    await db.query(`INSERT INTO controller_users (id, email, name, role) VALUES ($1, $2, 'Asha', 'administrator')`, [me.userId, `slack-${me.userId}@example.com`])
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const u = new URL(url)
      expect(u.origin).toBe('https://slack.com')
      const method = u.pathname.replace('/api/', '')
      calls.push({ method, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null, query: u.searchParams })
      const answer: Record<string, any> = {
        'auth.test': team,
        'conversations.list': { ok: true, channels: u.searchParams.get('cursor') ? [{ id: 'C0000001', name: 'alerts' }] : [{ id: 'C0000002', name: 'team', is_private: true }], response_metadata: { next_cursor: u.searchParams.get('cursor') ? '' : 'next' } },
        'chat.postMessage': post,
        'chat.getPermalink': { ok: true, permalink: 'https://jeffi.slack.com/archives/C0000002/p12' },
      }
      return new Response(JSON.stringify(answer[method]))
    })
  }, 120_000)

  beforeEach(async () => {
    calls.length = 0
    team = { ok: true, team: 'Jeffi team', team_id: 'T1', user: 'jeffi_controller' }
    post = { ok: true, channel: 'C0000002', ts: '1.2' }
    await db.query(`DELETE FROM team_slack_connection`)
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    await db?.query(`DELETE FROM team_slack_connection`)
    await db?.query(`DELETE FROM controller_audit_log WHERE actor_id = $1`, [me.userId]).catch(() => {})
    await db?.query(`DELETE FROM controller_users WHERE id = $1`, [me.userId])
    await endPool()
  })

  it('connects with a bot token, keeps it encrypted and never gives it back', async () => {
    await expect(slack.connectSlack(me, 'https://hooks.slack.com/services/x', req)).rejects.toMatchObject({ status: 400 })
    expect(calls).toHaveLength(0)
    const s = await slack.connectSlack(me, ` ${TOKEN} `, req)
    expect(s).toMatchObject({ connected: true, workspace: 'Jeffi team', bot: 'jeffi_controller', channel: null, connectedBy: 'Asha' })
    expect(JSON.stringify(s)).not.toContain('xoxb')
    const row = await db.queryOne<{ token_enc: string }>(`SELECT token_enc FROM team_slack_connection`)
    expect(row!.token_enc).not.toContain('xoxb')
    expect(calls[0]).toMatchObject({ method: 'auth.test', auth: `Bearer ${TOKEN}` })
  })

  it('says plainly when Slack does not accept the token', async () => {
    team = { ok: false, error: 'invalid_auth' }
    await expect(slack.connectSlack(me, TOKEN, req)).rejects.toThrow('Slack does not accept this token')
    expect(await slack.slackStatus()).toMatchObject({ connected: false })
  })

  it('offers every channel, keeps the chosen one, and forgets it with another workspace', async () => {
    await slack.connectSlack(me, TOKEN, req)
    expect(await slack.slackChannels()).toEqual([{ id: 'C0000001', name: 'alerts', private: false }, { id: 'C0000002', name: 'team', private: true }])
    await expect(slack.setSlackChannel(me, 'C9999999', req)).rejects.toMatchObject({ status: 400 })
    expect((await slack.setSlackChannel(me, 'C0000002', req)).channel).toEqual({ id: 'C0000002', name: 'team' })
    expect((await slack.connectSlack(me, TOKEN, req)).channel).toEqual({ id: 'C0000002', name: 'team' })
    team = { ...team, team_id: 'T2', team: 'Another' }
    expect(await slack.connectSlack(me, TOKEN, req)).toMatchObject({ workspace: 'Another', channel: null })
  })

  it('sends a page to the usual channel, or to the one picked, with a link back', async () => {
    await expect(slack.sendToSlack(me, { title: 'x', path: '/' }, req)).rejects.toMatchObject({ status: 409 })
    await slack.connectSlack(me, TOKEN, req)
    await expect(slack.sendToSlack(me, { title: 'x', path: '/' }, req)).rejects.toMatchObject({ status: 400 })
    await slack.setSlackChannel(me, 'C0000002', req)
    const sent = await slack.sendToSlack(me, { title: 'Execution', path: '/workflows/executions/e1?tab=runs', details: [{ facts: [['Failed', '1']] }] }, req)
    expect(sent).toEqual({ channel: 'C0000002', link: 'https://jeffi.slack.com/archives/C0000002/p12' })
    const message = calls.find(c => c.method === 'chat.postMessage')!.body
    expect(message).toMatchObject({ channel: 'C0000002', text: 'Execution', unfurl_links: false })
    expect(JSON.stringify(message.blocks)).toContain('https://controller.example/workflows/executions/e1?tab=runs')
    await slack.sendToSlack(me, { channelId: 'C0000001', title: 'x', path: '/' }, req)
    expect(calls.filter(c => c.method === 'chat.postMessage').at(-1)!.body.channel).toBe('C0000001')
    post = { ok: false, error: 'not_in_channel' }
    await expect(slack.sendToSlack(me, { title: 'x', path: '/' }, req)).rejects.toThrow('Invite it to the channel')
  })

  it('is gone after Disconnect', async () => {
    await slack.connectSlack(me, TOKEN, req)
    expect(await slack.disconnectSlack(me, req)).toMatchObject({ connected: false })
    expect(await db.queryOne(`SELECT 1 FROM team_slack_connection`)).toBeNull()
  })
})
