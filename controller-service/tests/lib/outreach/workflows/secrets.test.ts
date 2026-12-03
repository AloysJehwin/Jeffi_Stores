import { beforeEach, describe, expect, it, vi } from 'vitest'

const { query, recordEvent } = vi.hoisted(() => ({ query: vi.fn(), recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent }))
vi.mock('@/lib/crypto/token-cipher', () => ({ encryptToken: (s: string) => `enc:${s}`, decryptToken: (s: string) => (s === 'bad' ? (() => { throw new Error('x') })() : s.replace(/^enc:/, '')) }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ WorkflowError: class WorkflowError extends Error { constructor(m: string, public status = 400) { super(m) } } }))

import { deleteSecret, listSecrets, resolveSecrets, upsertSecret } from '@controller/lib/outreach/workflows/secrets'

const actor = { id: 'u1', label: 'admin@x' }
const row = { id: 's1', name: 'N8N_TOKEN', hint: '••••5678', created_by: 'admin@x', created_at: new Date(0), updated_at: new Date(0) }

beforeEach(() => {
  query.mockReset()
  recordEvent.mockClear()
})

describe('workflow secrets', () => {
  it('validates the name and value with a 400', async () => {
    await expect(upsertSecret('lower', 'abcdefgh', actor)).rejects.toMatchObject({ status: 400 })
    await expect(upsertSecret('OK', '', actor)).rejects.toMatchObject({ status: 400 })
    expect(query).not.toHaveBeenCalled()
  })

  it('stores the value encrypted with a hint, and audits the name only', async () => {
    query.mockResolvedValueOnce({ rows: [row] })
    const out = await upsertSecret('N8N_TOKEN', 'abcd12345678', actor)
    expect(query.mock.calls[0][1]).toEqual(['N8N_TOKEN', 'enc:abcd12345678', '••••5678', 'admin@x'])
    expect(out).not.toHaveProperty('value_enc')
    expect(recordEvent).toHaveBeenCalledWith(null, 'workflow_secret_saved', { actor: 'admin@x', data: { name: 'N8N_TOKEN' } })
    query.mockResolvedValueOnce({ rows: [row] })
    expect((await listSecrets())[0].name).toBe('N8N_TOKEN')
  })

  it('deletes and audits; reports a missing id as false', async () => {
    query.mockResolvedValueOnce({ rows: [] })
    expect(await deleteSecret('nope', actor)).toBe(false)
    query.mockResolvedValueOnce({ rows: [{ name: 'A_B' }] })
    expect(await deleteSecret('s1', actor)).toBe(true)
    expect(recordEvent).toHaveBeenCalledWith(null, 'workflow_secret_deleted', { actor: 'admin@x', data: { name: 'A_B' } })
  })

  it('resolves names, leaving missing and undecryptable ones absent', async () => {
    query.mockResolvedValueOnce({ rows: [{ name: 'A_B', value_enc: 'enc:v1' }, { name: 'C_D', value_enc: 'bad' }] })
    expect(await resolveSecrets(['A_B', 'C_D', 'E_F'])).toEqual({ A_B: 'v1' })
    expect(await resolveSecrets([])).toEqual({})
  })
})
