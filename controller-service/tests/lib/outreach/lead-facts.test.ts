// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { LEAD_KEYS } from '@controller/lib/outreach/workflows/inputs'
import { renderTemplate } from '@controller/lib/outreach/workflows/template'
import { corrections, forgetSaid, jobName, leadScope, otherBusinessThan, planFacts, sameBusinessFacts, saidBrief, setFacts, toolSource, tradeOf, unlessSaid, withPlan, type FactSource, type FactsRow, type LeadFacts } from '@controller/lib/outreach/lead-facts'

// "Which value wins": staff > what they said (call or WhatsApp, the later one) > inputs, which only fill gaps.

const listed: FactsRow = { phone: '+919876543210', business_name: 'Apple Store', category: 'Sweet shop', city: 'Madurai', extra: {} }
const write = (c: FactsRow, given: LeadFacts, source: FactSource, opts?: { refresh?: boolean }) => withPlan(c, planFacts(c, given, source, opts))

describe('which value wins', () => {
  it('a call corrects the inputs, and no input takes it back', () => {
    const said = write(listed, { city: 'Whitefield, Bangalore', whatTheyDo: 'We sell refurbished phones' }, 'call')
    expect(said.city).toBe('Whitefield, Bangalore')
    expect(said.category).toBe('Refurbished phone seller')
    const again = write(said, { city: 'Madurai', category: 'Sweet shop', whatTheyDo: 'Sweet shop' }, 'input', { refresh: true })
    expect([again.city, again.category]).toEqual([said.city, said.category])
    expect(corrections(said)).toEqual({ name: false, trade: true, place: true })
  })

  it('a short kind when their words give no profession, and another name is another business', () => {
    expect(write(listed, { whatTheyDo: 'Mostly second hand iPhones and Samsung, all checked properly before we hand them over to anyone at all' }, 'call').category).toBe('Electronics and mobiles')
    expect(corrections(write(listed, { businessName: 'Sri Ganesh Sweets' }, 'call')).name).toBe(true)
    expect(corrections(write({ ...listed, business_name: 'Sri Ganesh Sweets' }, { businessName: 'Ganesh Sweets' }, 'call')).name).toBe(false)
  })

  it('another spelling of the name is the same business, so what came with the lead stays', () => {
    const other = (was: string, now: string) => corrections(write({ ...listed, business_name: was }, { businessName: now }, 'call')).name
    const spellings = [['Annapoorna', 'Annapurna Hotel'], ['Lakshmi Tailors', 'Laxmi Tailoring'], ['Sri Balaji Mobiles', 'Sribalaji Mobiles'], ['Sweet House', 'Kumar Sweets'], ['Annapoorna Hotel', 'அன்னபூர்ணா ஹோட்டல்'], ['Ravi Tailors', 'Rani Tailors'], ['Jaya Medicals', 'New Jay Medicals'], ['Medical Shop', 'Kumar Medicals'], ['Chennai Silks', 'The Chennai Silks']]
    for (const [a, b] of spellings) expect([other(a, b), other(b, a)], `${a} / ${b}`).toEqual([false, false])
    // A trade, a town or an everyday word in common makes them no more alike, and of initials each letter counts.
    for (const [a, b] of [['KPN Travels', 'KPR Travels'], ['Madurai Muniyandi Vilas', 'Madurai Meenakshi Mess'], ['Mobile World', 'Fashion World'], ['Kumar Mess', 'Selvi Mess Non Veg'], ['Kumar Tailors', 'Lakshmi Tailors'], ['New City Mobiles', 'New Star Mobiles'], ['Sweet House', 'Mobile Shop'], ['Kumar Medicals', 'Selvam Medicals'], ['Royal Dry Cleaners', 'Classic Dry Cleaners'], ['குமார் மெடிக்கல்ஸ்', 'முருகன் மெடிக்கல்ஸ்']]) expect([other(a, b), other(b, a)], `${a} / ${b}`).toEqual([true, true])
  })

  it('the area the listed address names is the same place: address and hours stay', () => {
    const c: FactsRow = { ...listed, address: '12 Main Road, Anna Nagar, Madurai 625020', extra: { hours: '9-9' } }
    const moved = (row: FactsRow, city: string) => corrections(write(row, { city }, 'call')).place
    for (const city of ['Anna Nagar', 'Annanagar, Madurai', 'Madhurai']) expect(moved(c, city), city).toBe(false)
    for (const city of ['Whitefield, Bangalore', 'Chennai']) expect(moved(c, city), city).toBe(true)
    expect(leadScope(write(c, { city: 'Anna Nagar' }, 'call'), {})).toMatchObject({ city: 'Anna Nagar', address: c.address, hours: '9-9' })
    // A road is named after where it leads, a main road or a cross after the area it is in.
    const on = (address: string, city: string) => moved({ ...listed, address }, city)
    expect([on('45 Trichy Road, Madurai', 'Trichy'), on('8 Old Madras Road', 'Madras')]).toEqual([true, true])
    expect([on('12 Velachery Main Road', 'Velachery'), on('3 Anna Nagar 2nd Cross', 'Anna Nagar')]).toEqual([false, false])
    // Much else is called after a town: it is there only where a part of the address ends in it.
    for (const [address, city] of [['1 Trichy Main Road, Karur', 'Trichy'], ['5 Salem Main Road, Karur 639001', 'Salem'], ['22 Pondy Bazaar, Chennai', 'Puducherry']]) expect(on(address, city), address).toBe(true)
    for (const [address, city] of [['12 Raja Street, Srirangam, Trichy - 620 006', 'Trichy'], ['5 Car Street, Vangal, Karur District', 'Karur'], ['8 Lake Road Yercaud Salem Tamil Nadu 636601', 'Salem']]) expect(on(address, city), address).toBe(false)
    // A city by its other name, whichever of the two the list has; another script says nothing.
    const from = (list: string, city: string) => moved({ ...listed, city: list, address: `5 Lake View, ${list}` }, city)
    expect([from('Tiruchirappalli', 'Trichy'), from('Trichy', 'Thillai Nagar, Tiruchirapalli'), from('Bengaluru', 'Whitefield, Bangalore'), from('Madurai', 'மதுரை')]).toEqual([false, false, false, false])
    expect([from('Tiruchirappalli', 'Kovai'), from('Mangaluru', 'Bangalore')]).toEqual([true, true])
    // One town has the area of another's name, an address stands beside something or leads to it, and a lead can come with no town.
    const at = { ...listed, city: 'Chennai', address: '12 Main Road, Anna Nagar, Chennai 600040' }
    expect([moved(at, 'Anna Nagar'), moved(at, 'Anna Nagar, Madurai')]).toEqual([false, true])
    for (const [address, city] of [['45 Avinashi Main Road, Coimbatore', 'Avinashi'], ['Opp. Bank of Baroda, Station Road, Anand', 'Baroda']]) expect(on(address, city), address).toBe(true)
    expect([from('Coimbatore', 'Pollachi, Coimbatore'), from('Madurai', 'Thirumangalam near Madurai'), from('Noida', 'Greater Noida'), from('Madurai', 'Ponmeni, near Madurai')]).toEqual([true, true, true, false])
    const nowhere: FactsRow = { ...listed, city: null, address: '12 Big Bazaar Street, Trichy 620008' }
    expect(['Madurai', 'Tiruchirappalli', 'Srirangam'].map(city => moved(nowhere, city))).toEqual([true, false, false])
    // An address they gave themselves does not say where the listed one is.
    expect(moved(write(c, { address: '5 Lake Road, Kodaikanal' }, 'call'), 'Kodaikanal')).toBe(true)
  })

  it('no input brings back the trade of a business they renamed, or another than the one they gave', () => {
    const renamed = write({ ...listed, business_name: 'Kumar Tailors', category: 'Tailor' }, { businessName: 'Lakshmi Sweets' }, 'call')
    const again = write(renamed, { whatTheyDo: 'Tailor', category: 'Tailor' }, 'input', { refresh: true })
    expect((again.extra as any).brief).toEqual({ said: { businessName: 'Lakshmi Sweets' } })
    expect(leadScope(again, { category: 'Tailor' })).toMatchObject({ category: '', what_they_do: '' })
    expect(leadScope(write(again, { whatTheyDo: 'Sweets and savouries' }, 'call'), { category: 'Tailor' })).toMatchObject({ category: 'Sweets and savouries', what_they_do: 'Sweets and savouries' })
    const phones = write({ ...listed, category: null }, { category: 'Phone shop' }, 'call')
    expect((write(phones, { whatTheyDo: 'Sweets for weddings' }, 'input').extra as any).brief).toBeUndefined()
    expect((write(phones, { whatTheyDo: 'Refurbished phones with a warranty' }, 'input').extra as any).brief).toEqual({ whatTheyDo: 'Refurbished phones with a warranty' })
  })

  it('a workflow test forgets what a person said and puts back what each fact replaced', async () => {
    const said = write(write(listed, { businessName: 'Refone', city: 'Whitefield', whatTheyDo: 'We sell refurbished phones', hours: '9-9' }, 'call'), { ownerName: 'Asha' }, 'input')
    const calls: [string, unknown[]][] = []
    const db = { query: async (sql: string, p?: unknown[]) => void calls.push([sql, p ?? []]) }
    expect(await forgetSaid(db, { ...said, id: 'k1' })).toBe(true)
    const [sql, p] = calls[0]
    expect(sql).toContain("- 'brief' - 'inferred' - 'facts' - 'provenance'")
    const set = Object.fromEntries([...sql.matchAll(/(\w+) = \$(\d+)/g)].map(m => [m[1], p[Number(m[2]) - 1]]))
    expect(set).toMatchObject({ business_name: 'Apple Store', city: 'Madurai', category: 'Sweet shop' })
    // An input's stamp is no person's word: it stays.
    expect(Object.keys(JSON.parse(String(p.at(-1))))).toEqual(['ownerName'])
    expect(await forgetSaid(db, { ...listed, id: 'k1' })).toBe(false)
  })

  it('a test also empties what a person filled where there was nothing, and a name goes back to the number', async () => {
    const stranger: FactsRow = { phone: '+919876543210', business_name: '+919876543210', category: null, city: null, extra: { facts: { address: 'MG Road' } } }
    const said = write(stranger, { businessName: 'Refone', city: 'Whitefield', address: '12 Main Road' }, 'call')
    expect(said).toMatchObject({ business_name: 'Refone', city: 'Whitefield', address: '12 Main Road' })
    const query = vi.fn(async () => ({}))
    expect(await forgetSaid({ query }, { ...said, id: 'k1' })).toBe(true)
    const [sql, p] = query.mock.calls[0] as unknown as [string, unknown[]]
    const set = Object.fromEntries([...sql.matchAll(/(\w+) = \$(\d+)/g)].map(m => [m[1], p[Number(m[2]) - 1]]))
    expect(set).toMatchObject({ business_name: '+919876543210', city: null, address: null })
  })

  it('another name or place leaves the listed address and hours behind; what they gave themselves stays', () => {
    const c: FactsRow = { ...listed, business_name: 'Sri Ganesh Sweets', extra: { brief: { whatTheyDo: 'Sweets', address: '12 East Masi Street', hours: '9-9' } } }
    const renamed = write(c, { businessName: 'Refone' }, 'call')
    expect((renamed.extra as any).brief).toEqual({ said: { businessName: 'Refone' } })
    // The same name written another way changes the brief (and starts a new design) only where they typed it.
    const after = (was: FactsRow, businessName: string, source: FactSource) => (write(was, { businessName }, source).extra as any).brief.said?.businessName
    for (const name of ['REFONE', 'Refone.', 'Re Fone']) expect([after(renamed, name, 'call'), after(renamed, name, 'chat'), after(renamed, name, 'staff')], name).toEqual(['Refone', name, name])
    const pair = write(c, { businessName: 'A.K. Nuts & Spices' }, 'call')
    expect([after(pair, 'AK Nuts and Spices', 'call'), after(pair, 'AK Nuts', 'call')]).toEqual(['A.K. Nuts & Spices', 'AK Nuts'])
    const moved = write(write(c, { hours: '10-8' }, 'call'), { city: 'Whitefield' }, 'call')
    expect((moved.extra as any).brief).toMatchObject({ whatTheyDo: 'Sweets', hours: '10-8' })
    expect((moved.extra as any).brief).not.toHaveProperty('address')
    // and no later input brings the old place back
    const again = write(moved, { address: '12 East Masi Street' }, 'input', { refresh: true })
    expect(again.address).toBeUndefined()
  })

  it('has no trade for a business they renamed until they say what it does', () => {
    expect(tradeOf(listed)).toBe('Sweet shop')
    expect(tradeOf({ ...listed, category: null }, 'Bakery')).toBe('Bakery')
    expect(tradeOf({ ...listed, category: null })).toBeNull()
    const renamed = write({ ...listed, business_name: 'Sri Ganesh Sweets' }, { businessName: 'Refone' }, 'call')
    expect(tradeOf(renamed, 'Bakery')).toBeNull()
    expect(tradeOf(write(renamed, { whatTheyDo: 'We sell refurbished phones' }, 'call'))).toBe('Refurbished phone seller')
  })

  it('what they asked us not to show is not brought back by an input, only by themselves', () => {
    const c: FactsRow = { ...listed, extra: { brief: { leaveOut: ['address'] } } }
    expect(write(c, { address: '12 Main Road' }, 'input').address).toBeUndefined()
    const back = write(c, { address: '14 Main Road' }, 'call')
    expect(back.address).toBe('14 Main Road')
    expect((back.extra as any).brief).toMatchObject({ address: '14 Main Road', leaveOut: [] })
  })

  it('knows the trade they gave even when only the kind was saved', () => {
    expect(saidBrief(write(listed, { category: 'Phone shop' }, 'call'))).toEqual({ whatTheyDo: expect.stringMatching(/phone shop/i) })
    expect(saidBrief(listed)).toEqual({})
  })

  it('a call named for another business than the row keeps no listing numbers or place', () => {
    const facts = { business_name: 'Apple Store', google_rating: 4.6, review_count: 312, address: 'MG Road', city: 'Madurai' }
    expect(sameBusinessFacts({ ...listed, business_name: 'Sri Ganesh Sweets' }, facts)).toEqual({ business_name: 'Apple Store', city: 'Madurai' })
    expect(sameBusinessFacts(listed, facts)).toEqual(facts)
    expect(sameBusinessFacts({ ...listed, business_name: '+919876543210' }, facts)).toEqual(facts)
  })

  it('a call about another business than the row is unconfirmed until a person names one', () => {
    const sweets = { ...listed, business_name: 'Sri Ganesh Sweets' }
    expect(jobName({ business_name: ' Apple Store ', google_rating: 4.6 })).toBe('Apple Store')
    expect(jobName({ store_name: 'Apple Store' })).toBe('Apple Store')
    expect(jobName(undefined)).toBe('')
    expect(otherBusinessThan(sweets, 'Apple Store')).toBe(true)
    expect(otherBusinessThan(sweets, 'Ganesh Sweets')).toBe(false)
    expect(otherBusinessThan({ ...listed, business_name: '+919876543210' }, 'Apple Store')).toBe(false)
    expect(otherBusinessThan(write(sweets, { businessName: 'Apple Store' }, 'call'), 'Sri Ganesh Sweets')).toBe(false)
  })

  it('knows only what a person said', () => {
    const c = write({ ...listed, extra: { brief: { hours: '9-9' } } }, { whatTheyDo: 'We sell refurbished phones' }, 'call')
    expect(saidBrief(c)).toEqual({ whatTheyDo: 'We sell refurbished phones' })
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

  it('gives the steps the address and hours that came with the lead, not those of a place they left', () => {
    const c: FactsRow = { ...listed, address: '12 Main Road', extra: { hours: '9-9' } }
    expect(leadScope(c, {})).toMatchObject({ address: '12 Main Road', hours: '9-9' })
    expect(leadScope(listed, { address: '3 Temple Street', hours: '8-8' })).toMatchObject({ address: '3 Temple Street', hours: '8-8' })
    expect(leadScope(write(c, { city: 'Whitefield' }, 'call'), { address: '3 Temple Street', hours: '8-8' })).toMatchObject({ address: '', hours: '' })
  })

  it('gives the latest flags as plain values, empty when no call settled one', () => {
    expect(leadScope({ ...listed, flags: { interest: { value: 'interested', at: '2026-12-20T10:00:00.000Z', callId: 'k1' } } }, {}).flags).toEqual({ interest: 'interested' })
    expect(leadScope(null, { flags: 'x' }).flags).toEqual({})
    expect(renderTemplate('[{{lead.flags.interest}}]', { lead: leadScope(listed, {}) })).toBe('[]')
  })

  it('every lead key the editor offers is one the run fills', () => {
    expect(Object.keys(leadScope(null, {}))).toEqual(expect.arrayContaining([...LEAD_KEYS]))
  })
})
