import { describe, it, expect } from 'vitest'
import { crossingWith, numberRolesMap, resolveUses, type NumberHolder, type NumberMapInput } from '@/lib/messaging/number-roles'
import { MESSAGE_AUDIENCES } from '@jeffi/api-contracts'
import { PLATFORM_TENANT_ID, SENDER_AUDIENCES } from '@/lib/messaging/audiences'

const P = PLATFORM_TENANT_ID
const CUSTOMER = '+15550000001'
const STAFF = '+15550000002'
const ECOM = '+15550000003'
const API = '+15550000004'
const INBOX = '+15550000006'
const CALLER = '+911400000000'

const holder = (h: Partial<NumberHolder>): NumberHolder => ({ tenantId: P, holder: 'customer', channel: 'whatsapp', source: 'row', ...h })

describe('the numbers a message may name', () => {
  it('are all the platform has but the API service one, or a send from it is refused', () => {
    expect([...MESSAGE_AUDIENCES].sort()).toEqual(SENDER_AUDIENCES.filter(a => a !== 'api').sort())
  })
})

describe('crossingWith: the separation rule', () => {
  it('refuses the API service number for any other role, on any channel', () => {
    const api = [holder({ holder: 'api', channel: 'sms' })]
    for (const h of ['customer', 'admin', 'ecom', 'team', 'inbox'] as const)
      for (const channel of ['whatsapp', 'sms'] as const) expect(crossingWith({ tenantId: P, holder: h, channel }, api)).not.toBeNull()
  })

  it('refuses a number another role already has for the API service, the caller ID included', () => {
    expect(crossingWith({ tenantId: P, holder: 'api', channel: 'whatsapp' }, [holder({ holder: 'ecom', channel: 'sms' })])).not.toBeNull()
    expect(crossingWith({ tenantId: P, holder: 'api', channel: 'sms' }, [holder({ tenantId: null, holder: 'caller', channel: 'voice', source: 'setting' })])).not.toBeNull()
    expect(crossingWith({ tenantId: P, holder: 'api', channel: 'whatsapp' }, [holder({ holder: 'customer', source: 'env' })])).not.toBeNull()
  })

  it('never lets Team WhatsApp take the API service number', () => {
    expect(crossingWith({ tenantId: P, holder: 'team', channel: 'whatsapp' }, [holder({ holder: 'api', channel: 'whatsapp' })])?.holder).toBe('api')
  })

  it('keeps one audience per channel, across stores too', () => {
    expect(crossingWith({ tenantId: P, holder: 'team', channel: 'whatsapp' }, [holder({ holder: 'admin' })])).not.toBeNull()
    expect(crossingWith({ tenantId: 'store-1', holder: 'customer', channel: 'whatsapp' }, [holder({ tenantId: 'store-2' })])).not.toBeNull()
  })

  it('allows the same audience its other channel, and the caller ID on Team WhatsApp', () => {
    expect(crossingWith({ tenantId: P, holder: 'ecom', channel: 'sms' }, [holder({ holder: 'ecom', channel: 'whatsapp' })])).toBeNull()
    expect(crossingWith({ tenantId: P, holder: 'team', channel: 'whatsapp' }, [holder({ tenantId: null, holder: 'caller', channel: 'voice', source: 'setting' })])).toBeNull()
  })
})

const input = (rows: NumberMapInput['rows']): NumberMapInput => ({
  rows,
  platform: { whatsapp: { from: CUSTOMER, provider: 'twilio' }, sms: { from: CUSTOMER, provider: 'twilio' } },
  caller: { number: CALLER, provider: 'exotel' },
})

describe('numberRolesMap', () => {
  const live = input([
    { audience: 'admin', channel: 'whatsapp', sender: STAFF, status: 'active', provider: 'twilio' },
    { audience: 'ecom', channel: 'whatsapp', sender: ECOM, status: 'active', provider: 'twilio' },
    { audience: 'ecom', channel: 'sms', sender: ECOM, status: 'active', provider: 'twilio' },
    { audience: 'inbox', channel: 'whatsapp', sender: INBOX, status: 'active', provider: 'meta' },
  ])

  it('resolves every use: staff codes by SMS from the customer number, the API service from the ecom number', () => {
    const uses = Object.fromEntries(resolveUses(live).map(u => [u.role, u]))
    expect(uses.admin_sms).toMatchObject({ number: CUSTOMER, source: 'borrowed', from: 'customer' })
    expect(uses.api_whatsapp).toMatchObject({ number: ECOM, source: 'borrowed', from: 'ecom' })
    expect(uses.team_whatsapp).toMatchObject({ number: null, source: 'none' })
    expect(uses.caller_voice).toMatchObject({ number: CALLER, source: 'setting' })
  })

  it('flags the API service borrowing the ecom number and lists Team WhatsApp as unbound', () => {
    const map = numberRolesMap(live)
    const ecom = map.numbers.find(n => n.number === ECOM)!
    expect(ecom.warnings).toContainEqual(expect.objectContaining({ kind: 'crossing', role: 'api_whatsapp' }))
    expect(map.unbound.map(u => u.role)).toEqual(['team_whatsapp'])
    expect(map.numbers.find(n => n.number === CUSTOMER)!.status).toBe('env')
  })

  it('is clean once the API service has its own number', () => {
    const map = numberRolesMap(input([
      ...live.rows,
      { audience: 'api', channel: 'whatsapp', sender: API, status: 'active', provider: 'twilio' },
      { audience: 'api', channel: 'sms', sender: API, status: 'active', provider: 'twilio' },
    ]))
    expect(map.warnings.filter(w => w.kind === 'crossing')).toEqual([])
    expect(map.numbers.find(n => n.number === API)!.uses.map(u => u.role).sort()).toEqual(['api_sms', 'api_whatsapp'])
  })

  it('flags two roles holding one number as their own on a channel', () => {
    const map = numberRolesMap(input([{ audience: 'ecom', channel: 'whatsapp', sender: CUSTOMER, status: 'active' }]))
    expect(map.numbers.find(n => n.number === CUSTOMER)!.warnings.some(w => w.kind === 'crossing')).toBe(true)
  })
})
