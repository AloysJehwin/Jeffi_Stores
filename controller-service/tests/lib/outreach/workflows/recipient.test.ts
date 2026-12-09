// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), suppressed: vi.fn(), state: vi.fn() }))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ SHOWCASE_PROGRAM: 'showcase-offer', contactProgram: (a: string) => (a === 'shopper' ? 'store' : 'showcase-offer') }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  WorkflowError: class extends Error {
    constructor(m: string, public status = 400) {
      super(m)
    }
  },
}))

import { isTestNumber, NO_CONTACT, recipientRefusal, recipientScope, upsertRecipient } from '@controller/lib/outreach/workflows/recipient'

const sql = () => String(h.query.mock.calls.at(-1)![0]).replace(/\s+/g, ' ')
const params = () => h.query.mock.calls.at(-1)![1] as unknown[]

beforeEach(() => {
  vi.resetAllMocks()
  h.query.mockResolvedValue({ rows: [{ id: 'c1', phone: '+919000000012' }] })
  h.suppressed.mockResolvedValue(false)
  h.state.mockResolvedValue({ enabled: false, test_numbers: ['+919000000012'] })
})

describe('upsertRecipient', () => {
  it('inserts a lead in the Showcase program, source workflow, status new, and returns the row', async () => {
    const c = await upsertRecipient('90000 00012', { display: { name: 'Ravi', business_name: 'Sri Ganesh Sweets', category: 'Sweet shop', city: 'Madurai', language: 'ta' } })
    expect(c).toEqual({ id: 'c1', phone: '+919000000012' })
    expect(sql()).toContain("VALUES ($1, $2, $10, $8, $4, $5, $6, $7, 'workflow', 'new')")
    expect(params()).toEqual(['showcase-offer', '+919000000012', 'Sri Ganesh Sweets', 'Ravi', 'Sweet shop', 'Madurai', 'ta', 'lead', false, 'Sri Ganesh Sweets'])
  })

  it('a conflict never touches extra, status, consent, opt-out, list or dnd', async () => {
    await upsertRecipient('+919000000012')
    const update = sql().slice(sql().indexOf('DO UPDATE SET'))
    for (const col of ['status', 'consent', 'opted_out_at', 'list_id', 'dnd', 'handoff']) expect(update).not.toContain(col)
    // extra is only read (what a person said), never written
    expect(update).not.toMatch(/\bextra = /)
    expect(update).toContain('business_name')
    expect(update).toContain('updated_at')
  })

  it('without overwrite only blanks are filled; with it the given values replace', async () => {
    await upsertRecipient('+919000000012', { display: { city: 'Madurai' } })
    expect(params()[8]).toBe(false)
    expect(sql()).toContain("CASE WHEN $9::boolean OR NULLIF(c.city, '') IS NULL THEN COALESCE(NULLIF($6, ''), c.city) ELSE c.city END")
    await upsertRecipient('+919000000012', { display: { city: 'Madurai' }, overwrite: true })
    expect(params()[8]).toBe(true)
  })

  it('blank display values are passed as null so they never blank a column', async () => {
    await upsertRecipient('+919000000012', { display: { name: '  ', business_name: '', category: null } })
    expect(params().slice(2, 7)).toEqual([null, null, null, null, null])
    expect(params()[9]).toBe('+919000000012')
  })

  it('only a language in the supported list counts', async () => {
    await upsertRecipient('+919000000012', { display: { language: 'xx' } })
    expect(params()[6]).toBeNull()
    await upsertRecipient('+919000000012', { display: { language: 'hi' } })
    expect(params()[6]).toBe('hi')
  })

  it('a shopper goes in the shopper program with no business name', async () => {
    await upsertRecipient('+919000000012', { kind: 'shopper', display: { name: 'Asha' } })
    expect(params()[0]).toBe('store')
    expect(params()[7]).toBe('shopper')
    expect(params()[9]).toBeNull()
  })

  it('a bad number throws and writes nothing', async () => {
    await expect(upsertRecipient('12345')).rejects.toThrow('Not a valid Indian mobile number: 12345')
    await expect(upsertRecipient('')).rejects.toThrow('(blank)')
    expect(h.query).not.toHaveBeenCalled()
  })
})

describe('recipientRefusal', () => {
  it('is suppressed for a number on the suppression list, without reading contacts', async () => {
    h.suppressed.mockResolvedValue(true)
    expect(await recipientRefusal('+919000000012')).toBe('suppressed')
    expect(h.query).not.toHaveBeenCalled()
  })

  it('is opted_out when any program’s row has the number opted out, by timestamp or status', async () => {
    h.query.mockResolvedValue({ rows: [{ status: 'new', opted_out_at: null }, { status: 'queued', opted_out_at: '2026-12-01' }] })
    expect(await recipientRefusal('+919000000012')).toBe('opted_out')
    h.query.mockResolvedValue({ rows: [{ status: 'opted_out', opted_out_at: null }] })
    expect(await recipientRefusal('+919000000012')).toBe('opted_out')
    expect(sql()).toContain('WHERE phone = $1')
    expect(params()).toEqual(['+919000000012'])
  })

  it('is suppressed for a row with that status, and null for a clean or unknown number', async () => {
    h.query.mockResolvedValue({ rows: [{ status: 'suppressed', opted_out_at: null }] })
    expect(await recipientRefusal('9000000012')).toBe('suppressed')
    h.query.mockResolvedValue({ rows: [{ status: 'interested', opted_out_at: null }] })
    expect(await recipientRefusal('+919000000012')).toBeNull()
    h.query.mockResolvedValue({ rows: [] })
    expect(await recipientRefusal('+919000000012')).toBeNull()
  })
})

describe('isTestNumber', () => {
  it('is true only for a number in the Showcase program’s test numbers, whatever its format', async () => {
    expect(await isTestNumber('+919000000012')).toBe(true)
    expect(await isTestNumber('90000 00012')).toBe(true)
    expect(await isTestNumber('+919000000099')).toBe(false)
    expect(await isTestNumber('nope')).toBe(false)
    expect(h.state).toHaveBeenCalledWith('showcase-offer')
  })

  it('is false when the program has no test numbers', async () => {
    h.state.mockResolvedValue({ enabled: true })
    expect(await isTestNumber('+919000000012')).toBe(false)
  })
})

describe('recipientScope', () => {
  it('is the number and language, and empty for no contact', () => {
    expect(recipientScope({ id: 'c1', phone: '+919000000012', language: 'ta', business_name: 'X' } as never)).toEqual({ phone: '+919000000012', language: 'ta' })
    expect(recipientScope(NO_CONTACT)).toEqual({})
  })
})
