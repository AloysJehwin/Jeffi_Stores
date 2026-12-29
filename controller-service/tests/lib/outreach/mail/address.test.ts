import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { readAddress } from '@controller/lib/outreach/mail/address'
import { checkAddress, LookupFailed, mailServer, type MailDns } from '@controller/lib/outreach/mail/check'
import { suppressionKey } from '@controller/lib/ecom-campaigns/suppression'

const nothing = (code: string) => Object.assign(new Error(code), { code })
/** Name servers that know only what a test tells them; everything else does not exist. */
const dns = (o: { mx?: Record<string, { exchange: string; priority: number }[] | string>; a?: Record<string, string[]>; aaaa?: Record<string, string[]> }): MailDns => {
  const answer = async (known: Record<string, any> | undefined, name: string) => {
    const got = known?.[name] ?? (o.mx?.[name] ? 'ENODATA' : 'ENOTFOUND')
    if (typeof got === 'string') throw nothing(got)
    return got
  }
  return { resolveMx: (d: string) => answer(o.mx, d), resolve4: (d: string) => answer(o.a, d), resolve6: (d: string) => answer(o.aaaa, d) } as MailDns
}

describe('readAddress', () => {
  it.each([
    ['Hello@Saree-House.com ', 'hello@saree-house.com', { role: true, free: false }],
    ['mailto:asha.sarees@gmail.com?subject=Hi', 'asha.sarees@gmail.com', { role: false, free: true }],
    ['info@shop.com.au', 'info@shop.com.au', { role: true, free: false }],
    ['orders+web@shop.co', 'orders+web@shop.co', { role: false, free: false }],
    ['kontakt@bücher.example', 'kontakt@xn--bcher-kva.example', { role: false, free: false }],
  ])('takes %s', (raw, address, more) => {
    expect(readAddress(raw)).toMatchObject({ address, fault: null, meant: null, ...more })
    // The form the no-contact list knows it by.
    expect(suppressionKey(address)).toEqual({ channel: 'email', value: address })
  })

  it.each([
    ['form', ['', 'shop', '@shop.com', 'a b@shop.com', 'a..b@shop.com', '.a@shop.com', 'a@shop', 'a@-shop.com', 'a@shop.c0m', `${'a'.repeat(65)}@shop.com`, 'a@shop.com, b@shop.com']],
    ['placeholder', ['name@example.com', 'yourname@shop.com', 'info@yourdomain.com']],
    ['throwaway', ['x@mailinator.com', 'x@yopmail.com']],
    ['desk', ['noreply@shop.com', 'no-reply@shop.com', 'privacy@shop.com', 'jobs+uk@shop.com', 'abuse@shop.com']],
  ] as const)('refuses as %s', (fault, all) => {
    for (const raw of all) expect([raw, readAddress(raw).fault]).toEqual([raw, fault])
  })

  it('names the domain that was meant', () => {
    expect(readAddress('asha@gmial.com')).toMatchObject({ fault: 'typo', meant: 'gmail.com' })
  })
})

describe('mailServer', () => {
  const at = (exchange: string, priority = 10) => ({ exchange, priority })

  it('names the first server that can be reached from outside', async () => {
    const d = dns({ mx: { 'shop.com': [at('backup.shop.com', 20), at('MX1.Shop.com.', 10)] }, a: { 'mx1.shop.com': ['10.0.0.5'], 'backup.shop.com': ['203.0.114.7'] } })
    expect(await mailServer('shop.com', d)).toEqual({ host: 'backup.shop.com', fault: null })
    const v6 = dns({ mx: { 'shop.com': [at('mx.shop.com')] }, aaaa: { 'mx.shop.com': ['2606:4700::1'] } })
    expect(await mailServer('shop.com', v6)).toEqual({ host: 'mx.shop.com', fault: null })
  })

  it.each([
    ['no_domain', dns({})],
    ['no_mail_server', dns({ mx: { 'shop.com': 'ENODATA' }, a: { 'shop.com': ['203.0.114.7'] } })],
    ['no_mail_server', dns({ mx: { 'shop.com': [at('gone.shop.com')] } })],
    ['refuses_mail', dns({ mx: { 'shop.com': [at('', 0)] } })],
  ])('says %s', async (fault, d) => {
    expect(await mailServer('shop.com', d)).toEqual({ host: null, fault })
  })

  it('a look-up nobody answered says nothing about the address', async () => {
    await expect(mailServer('shop.com', dns({ mx: { 'shop.com': 'ETIMEOUT' } }))).rejects.toThrow(LookupFailed)
  })
})

describe('checkAddress', () => {
  beforeEach(() => void h.query.mockReset())
  const good = dns({ mx: { 'shop.com': [{ exchange: 'mx.shop.com', priority: 10 }] }, a: { 'mx.shop.com': ['203.0.114.7'] } })

  it('asks nobody about an address that is wrong by itself', async () => {
    expect(await checkAddress('noreply@shop.com', { dns: dns({}) })).toMatchObject({ address: 'noreply@shop.com', fault: 'desk', mailHost: null })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('keeps what it heard about the domain, never the address', async () => {
    h.query.mockImplementation(async (q: string, p: unknown[]) => ({ rows: q.startsWith('SELECT') ? [] : [{ mail_host: p[1], fault: p[2], checked_at: new Date('2027-01-04T10:00:00Z') }] }))
    expect(await checkAddress('Info@Shop.com', { dns: good })).toEqual({ address: 'info@shop.com', fault: null, meant: null, role: true, free: false, mailHost: 'mx.shop.com', checkedAt: '2027-01-04T10:00:00.000Z' })
    expect(JSON.stringify(h.query.mock.calls)).not.toContain('info')
    expect(h.query.mock.calls[1][1]).toEqual(['shop.com', 'mx.shop.com', null])
  })

  it('uses a recent answer, and asks again when told to', async () => {
    h.query.mockResolvedValue({ rows: [{ mail_host: null, fault: 'no_domain', checked_at: new Date('2027-01-01T10:00:00Z') }] })
    expect(await checkAddress('info@shop.com', { dns: dns({}) })).toMatchObject({ fault: 'no_domain', checkedAt: '2027-01-01T10:00:00.000Z' })
    expect(h.query).toHaveBeenCalledTimes(1)
    h.query.mockReset().mockResolvedValue({ rows: [{ mail_host: 'mx.shop.com', fault: null, checked_at: new Date() }] })
    expect(await checkAddress('info@shop.com', { dns: good, fresh: true })).toMatchObject({ fault: null })
    expect(h.query.mock.calls[0][0]).toContain('INSERT INTO outreach_mail_domains')
  })

  it('keeps nothing of a failed look-up', async () => {
    h.query.mockResolvedValue({ rows: [] })
    await expect(checkAddress('info@shop.com', { dns: dns({ mx: { 'shop.com': 'ESERVFAIL' } }) })).rejects.toThrow('ESERVFAIL')
    expect(h.query).toHaveBeenCalledTimes(1)
  })
})
