import { describe, it, expect, vi } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ mainPool: vi.fn() }))

import { mainPool } from '@jeffi/tenancy'
import { advisoryLeader, onlyLeader } from '../src/leader'

function fake(lock: { free: boolean }) {
  const client = {
    query: vi.fn(async (q: any) => ({ rows: String(q.text ?? q).includes('pg_try_advisory_lock') ? [{ locked: lock.free }] : [] })),
    release: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  }
  const pool = { connect: vi.fn(async () => client) }
  return { client, pool }
}

describe('advisoryLeader', () => {
  it('takes the lock once and keeps its connection', async () => {
    const { client, pool } = fake({ free: true })
    const leads = advisoryLeader(pool as any, 'platform')
    expect(await leads()).toBe(true)
    expect(await leads()).toBe(true)
    expect(pool.connect).toHaveBeenCalledTimes(1)
    expect(client.release).not.toHaveBeenCalled()
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('pg_try_advisory_lock'), ['platform'])
  })

  it('hands the connection back while another holds the lock, and asks again next time', async () => {
    const lock = { free: false }
    const { client, pool } = fake(lock)
    const leads = advisoryLeader(pool as any, 'acme')
    expect(await leads()).toBe(false)
    expect(client.release).toHaveBeenCalledWith()
    lock.free = true
    expect(await leads()).toBe(true)
    expect(pool.connect).toHaveBeenCalledTimes(2)
  })

  it('discards a dead connection and takes the lock afresh', async () => {
    const { client, pool } = fake({ free: true })
    const leads = advisoryLeader(pool as any, 'platform')
    await leads()
    client.query.mockRejectedValueOnce(new Error('connection lost'))
    expect(await leads()).toBe(true)
    expect(client.release).toHaveBeenCalledWith(true)
    expect(pool.connect).toHaveBeenCalledTimes(2)
  })

  it('does not lead when the database cannot be reached', async () => {
    const log = vi.fn()
    const leads = advisoryLeader({ connect: vi.fn(async () => { throw new Error('db down') }) } as any, 'platform', log)
    expect(await leads()).toBe(false)
    expect(log).toHaveBeenCalledWith('poller lock: db down')
  })

  it('answers ticks that coincide with one attempt', async () => {
    const { pool } = fake({ free: true })
    const leads = advisoryLeader(pool as any, 'platform')
    expect(await Promise.all([leads(), leads()])).toEqual([true, true])
    expect(pool.connect).toHaveBeenCalledTimes(1)
  })
})

describe('onlyLeader', () => {
  it('runs the work only on the pod that holds the lock', async () => {
    const lock = { free: false }
    vi.mocked(mainPool).mockReturnValue(fake(lock).pool as any)
    const run = vi.fn()
    const tick = onlyLeader(run)
    await tick()
    expect(run).not.toHaveBeenCalled()
    lock.free = true
    await tick()
    expect(run).toHaveBeenCalledTimes(1)
  })
})
