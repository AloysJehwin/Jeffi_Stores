// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { LEAD_KEYS } from '@controller/lib/outreach/workflows/inputs'
import { corrections, leadScope, planFacts, setFacts, toolSource, unlessSaid, withPlan, type FactSource, type FactsRow, type LeadFacts } from '@controller/lib/outreach/lead-facts'

// "Which value wins": staff > what they said (call or WhatsApp, the later one) > inputs, which only fill gaps.

const listed: FactsRow = { phone: '+919876543210', business_name: 'Apple Store', category: 'Sweet shop', city: 'Madurai', extra: {} }
const write = (c: FactsRow, given: LeadFacts, source: FactSource, opts?: { refresh?: boolean }) => withPlan(c, planFacts(c, given, source, opts))

describe('which value wins', () => {
  it('a call corrects the inputs, and no input takes it back', () => {
    const said = write(listed, { city: 'Whitefield, Bangalore', whatTheyDo: 'We sell refurbished phones' }, 'call')
    expect(said.city).toBe('Whitefield, Bangalore')
    expect(said.category).toMatch(/phone/i)
    const again = write(said, { city: 'Madurai', category: 'Sweet shop', whatTheyDo: 'Sweet shop' }, 'input', { refresh: true })
    expect([again.city, again.category]).toEqual([said.city, said.category])
    expect(corrections(said)).toEqual({ trade: true, place: true })
  })

  it('an input fills an empty fact, and replaces another input only when it is a refresh', () => {
    expect(write({ ...listed, city: null }, { city: 'Salem' }, 'input').city).toBe('Salem')
    expect(write(listed, { city: 'Salem' }, 'input').city).toBe('Madurai')
    expect(write(listed, { city: 'Salem' }, 'input', { refresh: true }).city).toBe('Salem')
  })

  it('a call and a WhatsApp reply are equals: the later wins; staff beats both', () => {
    const chat = write(write(listed, { city: 'Whitefield' }, 'call'), { city: 'Indiranagar' }, 'chat')
    expect(chat.city).toBe('Indiranagar')
    const staff = write(chat, { city: 'Hoskote' }, 'staff')
    expect(write(staff, { city: 'Whitefield' }, 'call').city).toBe('Hoskote')
  })

  it('a person’s move drops the input’s details of the old trade and place', () => {
    const c: FactsRow = { ...listed, extra: { brief: { highlights: ['fresh laddoos'], address: '12 East Masi Street' } } }
    const said = write(c, { whatTheyDo: 'We sell refurbished phones', city: 'Whitefield' }, 'call')
    expect((said.extra as any).brief).not.toHaveProperty('highlights')
    expect((said.extra as any).brief).not.toHaveProperty('address')
  })

  it('writes the columns and the stamps in one statement', async () => {
    const query = vi.fn(async () => ({}))
    await setFacts({ query }, { ...listed, id: 'k1' }, { ownerName: 'Asha' }, 'chat')
    const [sql, params] = query.mock.calls[0] as unknown as [string, string[]]
    expect(sql).toContain('UPDATE outreach_contacts SET owner_name = $2')
    expect(JSON.parse(params.at(-1)!)).toMatchObject({ ownerName: { source: 'chat' } })
  })
})

describe('who is speaking', () => {
  it('maps a tool call to its source', () => {
    expect(toolSource({ channel: 'voice', actor: 'voice' })).toBe('call')
    expect(toolSource({ channel: 'whatsapp', actor: 'outreach:agent' })).toBe('chat')
    expect(toolSource({ channel: 'whatsapp', actor: 'workflow:w1' })).toBe('input')
    expect(toolSource({ channel: 'follow_up' })).toBe('input')
    expect(toolSource({ channel: 'whatsapp', actor: 'admin:a1' })).toBe('staff')
  })

  it('guards an upsert column against replacing what a person said', () => {
    expect(unlessSaid('c', 'city', 'city', '$6')).toBe("CASE WHEN COALESCE(c.extra->'provenance'->'city'->>'source', 'input') <> 'input' AND NULLIF(c.city, '') IS NOT NULL THEN c.city ELSE $6 END")
  })
})

describe('{{lead.*}}', () => {
  it('reads the contact first, then the run’s input; a phone number is no name', () => {
    const lead = leadScope({ ...listed, business_name: listed.phone, city: 'Whitefield' }, { business_name: 'Apple Store', city: 'Madurai', notes: 'since 1990' })
    expect(lead).toMatchObject({ business_name: 'Apple Store', city: 'Whitefield', category: 'Sweet shop', notes: 'since 1990' })
    expect(leadScope(null, { city: 'Madurai' })).toMatchObject({ city: 'Madurai', business_name: '' })
  })

  it('leaves the input’s notes out once they said it is another trade', () => {
    const said = write(listed, { whatTheyDo: 'We sell refurbished phones' }, 'call')
    expect(leadScope(said, { notes: 'famous for laddoos' }).notes).toBe('')
  })

  it('every lead key the editor offers is one the run fills', () => {
    expect(Object.keys(leadScope(null, {}))).toEqual(expect.arrayContaining([...LEAD_KEYS]))
  })
})
