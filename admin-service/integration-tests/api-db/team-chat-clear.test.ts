// @vitest-environment node
//
// DB-backed (jeffi_test): deleting a team chat's content on real SQL. Members stay, others' replies survive, and a file
// a forwarded copy still holds is kept.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const h = vi.hoisted(() => ({ deleted: [] as string[], events: [] as any[] }))
vi.mock('@/lib/shared/s3', async orig => ({ ...(await orig<any>()), deleteObjectKey: async (k: string) => void h.deleted.push(k), presignObjectGet: async () => '' }))
vi.mock('@/lib/team-hub/events', async orig => ({ ...(await orig<any>()), publishScoped: async (_s: unknown, _to: string[], e: unknown) => void h.events.push(e) }))

describe.skipIf(!API_DB_ENABLED)('deleting the content of a team chat (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let lib: typeof import('@/lib/team-hub/messages')
  const [me, other, group, elsewhere] = Array.from({ length: 4 }, () => crypto.randomUUID())
  const tag = crypto.randomBytes(3).toString('hex')
  const file = (n: string) => ({ key: `team-hub/${me}/${n}-${tag}.png`, url: '', name: `${n}.png`, type: 'image/png', size: 1, kind: 'image' })
  const say = async (channel: string, author: string, body: string, over: { root?: string; files?: unknown[] } = {}) =>
    (await db.queryOne<{ id: string }>(`INSERT INTO team_messages (channel_id, author_id, body, thread_root_id, attachments) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id`, [channel, author, body, over.root ?? null, JSON.stringify(over.files ?? [])]))!.id
  const left = async () => (await db.queryMany<{ body: string; gone: boolean }>(`SELECT body, deleted_at IS NOT NULL AS gone FROM team_messages WHERE channel_id = $1 ORDER BY created_at, body`, [group])).map(r => (r.gone ? '(deleted)' : r.body)).sort()

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    lib = await import('@/lib/team-hub/messages')
    for (const [id, name] of [[me, 'me'], [other, 'other']]) {
      await db.query(`INSERT INTO users (id, email, first_name) VALUES ($1, $2, $3)`, [id, `${name}-${tag}@example.com`, name])
      await db.query(`INSERT INTO admins (id, user_id, role) VALUES ($1, $1, 'manager')`, [id])
    }
    for (const c of [group, elsewhere]) {
      await db.query(`INSERT INTO team_channels (id, kind, name, created_by) VALUES ($1, 'group', $2, $3)`, [c, `G ${tag}`, other])
      await db.query(`INSERT INTO team_channel_members (channel_id, admin_id, role) VALUES ($1, $2, 'member'), ($1, $3, 'owner')`, [c, me, other])
    }
  }, 120_000)

  beforeEach(async () => {
    h.deleted.length = h.events.length = 0
    await db.query(`DELETE FROM team_messages WHERE channel_id = ANY($1::uuid[])`, [[group, elsewhere]])
    const mine = await say(group, me, 'mine with a reply', { files: [file('kept'), file('gone')] })
    await say(group, other, 'their reply', { root: mine })
    await say(group, me, 'my own line')
    const theirs = await say(group, other, 'their line')
    await say(group, me, 'my reply', { root: theirs })
    await say(elsewhere, other, 'forwarded', { files: [file('kept')] })
  })

  afterAll(async () => {
    await db?.query(`DELETE FROM team_channels WHERE id = ANY($1::uuid[])`, [[group, elsewhere]])
    await db?.query(`DELETE FROM admins WHERE id = ANY($1::uuid[])`, [[me, other]])
    await db?.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[me, other]])
    await endPool()
  })

  it('takes only my messages; one that others replied to keeps its place, empty', async () => {
    await lib.clearChannel(me, group, 'mine')
    expect(await left()).toEqual(['(deleted)', 'their line', 'their reply'])
    expect(h.deleted).toEqual([file('gone').key])
    expect(h.events).toEqual([{ type: 'cleared', channelId: group, authorId: me }])
  })

  it("empties the chat for everyone on its owner's word, and leaves the members and other chats alone", async () => {
    await expect(lib.clearChannel(me, group, 'all')).rejects.toMatchObject({ status: 403 })
    expect(await left()).toHaveLength(5)
    await lib.clearChannel(other, group, 'all')
    expect(await left()).toEqual([])
    expect(await db.queryOne(`SELECT count(*)::int AS n FROM team_channel_members WHERE channel_id = $1`, [group])).toEqual({ n: 2 })
    expect(await db.queryOne(`SELECT count(*)::int AS n FROM team_messages WHERE channel_id = $1`, [elsewhere])).toEqual({ n: 1 })
    expect(h.events).toEqual([{ type: 'cleared', channelId: group, authorId: null }])
  })

  it('tells a reader whose last message is gone to start over', async () => {
    const last = await say(group, me, 'the newest')
    await lib.clearChannel(me, group, 'all', undefined, true)
    expect(await lib.listMessages(me, group, { after: last })).toMatchObject({ messages: [], gone: true })
  })

  it("lets a group's owner delete another member's message, and nobody else", async () => {
    const mine = await say(group, me, 'please remove')
    const theirs = await say(group, other, 'not yours')
    await expect(lib.deleteMessage(me, theirs)).rejects.toMatchObject({ status: 403 })
    await lib.deleteMessage(other, mine)
    expect(await left()).not.toContain('please remove')
  })
})
