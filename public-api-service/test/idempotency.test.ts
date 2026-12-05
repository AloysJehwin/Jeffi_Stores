import { describe, it, expect, vi } from 'vitest'
import Fastify from 'fastify'
import { idempotencyHooks, idempotencyStore, keepsKey, requestHash, stableJson, storable, MAX_STORED_BYTES, type IdempotencyStore } from '../src/idempotency'

describe('what is hashed and kept', () => {
  it('ignores object key order, not array order', () => {
    expect(stableJson({ b: 1, a: [2, 1], c: undefined })).toBe('{"a":[2,1],"b":1}')
    expect(requestHash('POST', '/v1/x', { a: 1, b: 2 })).toBe(requestHash('POST', '/v1/x', { b: 2, a: 1 }))
    expect(requestHash('POST', '/v1/x', { a: 1 })).not.toBe(requestHash('POST', '/v1/y', { a: 1 }))
    expect(requestHash('POST', '/v1/x', { a: 1 })).not.toBe(requestHash('PATCH', '/v1/x', { a: 1 }))
  })

  it('releases the key when nothing was done', () => {
    expect([200, 201, 400, 422].map(keepsKey)).toEqual([true, true, true, true])
    expect([402, 408, 429, 500, 503].map(keepsKey)).toEqual([false, false, false, false, false])
  })

  it('stores text and JSON up to the cap, nothing else', () => {
    expect(storable('{"a":1}', 'application/json')).toBe('{"a":1}')
    expect(storable(null, '')).toBe('')
    expect(storable('%PDF', 'application/pdf')).toBeNull()
    expect(storable('x'.repeat(MAX_STORED_BYTES + 1), 'text/plain')).toBeNull()
  })
})

describe('idempotencyStore', () => {
  const db = (won: boolean, row?: object) =>
    vi.fn(async (sql: string) => ({ rows: sql.includes('INSERT INTO') ? (won ? [{ owner: 'o' }] : []) : sql.startsWith('SELECT') && row ? [row] : [] }))

  it('claims a new key', async () => {
    expect((await idempotencyStore(db(true)).begin('s', 'k', 'h')).kind).toBe('claimed')
  })

  it('reports a taken key', async () => {
    const begin = (row?: object) => idempotencyStore(db(false, row)).begin('s', 'k', 'h')
    expect((await begin({ request_hash: 'other', status: 'done' })).kind).toBe('mismatch')
    expect((await begin({ request_hash: 'h', status: 'in_progress' })).kind).toBe('in_progress')
    expect(await begin({ request_hash: 'h', status: 'done', response_status: 201, response_body: '{}', content_type: 'application/json' }))
      .toEqual({ kind: 'replay', status: 201, body: '{}', contentType: 'application/json' })
  })
})

function memoryStore(): IdempotencyStore {
  const rows = new Map<string, { hash: string; done?: { status: number; body: string | null; contentType: string | null } }>()
  return {
    async begin(scope, key, hash) {
      const row = rows.get(scope + key)
      if (!row) {
        rows.set(scope + key, { hash })
        return { kind: 'claimed', owner: 'o' }
      }
      if (row.hash !== hash) return { kind: 'mismatch' }
      return row.done ? { kind: 'replay', ...row.done } : { kind: 'in_progress' }
    },
    async complete(h, status, body, contentType) {
      rows.get(h.scope + h.key)!.done = { status, body, contentType }
    },
    async release(h) {
      rows.delete(h.scope + h.key)
    },
  }
}

function build(handler: (reply: any) => unknown, store = memoryStore()) {
  const app = Fastify()
  const idem = idempotencyHooks(store, () => 'key-1')
  app.post('/x', { preHandler: idem.preHandler, onSend: idem.onSend }, async (_req, reply) => handler(reply))
  const post = (key: string | null, body: object = { a: 1 }) =>
    app.inject({ method: 'POST', url: '/x', payload: body, headers: key ? { 'idempotency-key': key } : {} }).then(r => r)
  return { post }
}

describe('idempotency hooks', () => {
  it('replays the stored answer and runs the handler once', async () => {
    const handler = vi.fn((reply: any) => reply.code(201).send({ id: 'm1' }))
    const { post } = build(handler)
    const first = await post('k')
    const again = await post('k')
    expect(again.statusCode).toBe(201)
    expect(again.body).toBe(first.body)
    expect(again.headers['idempotent-replayed']).toBe('true')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('refuses the same key for another body with 422', async () => {
    const { post } = build(() => ({ ok: true }))
    await post('k', { a: 1 })
    const other = await post('k', { a: 2 })
    expect(other.statusCode).toBe(422)
    expect(other.json().error).toBe('idempotency_key_reused')
  })

  it('answers 409 while the first is still running', async () => {
    let finish!: () => void
    let entered!: () => void
    const gate = new Promise<void>(r => (finish = r))
    const started = new Promise<void>(r => (entered = r))
    const { post } = build(async () => {
      entered()
      await gate
      return { ok: true }
    })
    const first = post('k')
    await started
    const second = await post('k')
    expect(second.statusCode).toBe(409)
    expect(second.json().error).toBe('idempotency_in_progress')
    finish()
    expect((await first).statusCode).toBe(200)
  })

  it('frees the key after a server error', async () => {
    const handler = vi.fn((reply: any) => reply.code(500).send({ error: 'x' }))
    const { post } = build(handler)
    await post('k')
    await post('k')
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('stays out of the way without a key or a working store, and rejects a bad key', async () => {
    const handler = vi.fn(() => ({ ok: true }))
    const { post } = build(handler)
    await post(null)
    await post(null)
    expect(handler).toHaveBeenCalledTimes(2)
    expect((await post('k'.repeat(256))).statusCode).toBe(400)

    const broken = { ...memoryStore(), begin: async () => Promise.reject(new Error('down')) }
    expect((await build(handler, broken).post('k')).statusCode).toBe(200)
  })
})
