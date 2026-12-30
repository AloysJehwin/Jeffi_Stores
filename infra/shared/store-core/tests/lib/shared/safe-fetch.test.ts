// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'

// A link someone else typed in is fetched only from the public internet: no private, local or reserved address in any
// spelling, and the address the connection really uses is the one checked.

import { fetchPublic, privateAddress, publicLookup } from '@/lib/shared/safe-fetch'

const dns = { answer: [] as { address: string; family: number }[] }
const resolve = ((_host: string, _opts: unknown, cb: (err: Error | null, addrs: unknown) => void) => cb(null, dns.answer)) as never

describe('privateAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '100.64.0.1', '198.18.0.1', '0.0.0.0',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::127.0.0.1', '::7f00:1', '::ffff:0:7f00:1',
    '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '64:ff9b:1::1', '2002:7f00:1::1', '2002:a00:1::1',
    'fd00::1', 'fe80::1%eth0', 'ff02::1', '2001:db8::1', '2001::1', '100::1', 'not an address',
  ])('refuses %s', ip => expect(privateAddress(ip)).toBe(true))

  it.each(['8.8.8.8', '93.184.216.34', '2606:4700::6810:84e5', '::ffff:8.8.8.8', '::ffff:808:808', '64:ff9b::808:808', '2002:808:808::1', '2a00:1450:4001:80e::200e'])(
    'lets %s through',
    ip => expect(privateAddress(ip)).toBe(false)
  )
})

describe('fetchPublic', () => {
  it.each(['http://[::ffff:7f00:1]/', 'http://[::ffff:127.0.0.1]/x', 'https://[64:ff9b::a9fe:a9fe]/', 'http://2130706433/', 'http://0x7f.1/'])(
    'refuses %s before connecting',
    async url => expect(fetchPublic(url, 1000)).rejects.toThrow('private address')
  )

  it('refuses other ports and schemes', async () => {
    await expect(fetchPublic('http://example.com:8080/', 1000)).rejects.toThrow('standard web ports')
    await expect(fetchPublic('file:///etc/passwd', 1000)).rejects.toThrow('http(s)')
  })
})

describe('publicLookup', () => {
  beforeEach(() => {
    dns.answer = []
  })
  const ask = (all: boolean) =>
    new Promise<{ err: Error | null; address?: unknown; family?: number }>(done =>
      publicLookup(resolve)('pages.example.com', { all }, (err, address, family) => done({ err, address, family }))
    )

  it('connects only when every address the name gives now is public', async () => {
    dns.answer = [{ address: '93.184.216.34', family: 4 }]
    expect(await ask(false)).toEqual({ err: null, address: '93.184.216.34', family: 4 })
    expect(await ask(true)).toMatchObject({ err: null, address: [{ address: '93.184.216.34', family: 4 }] })
  })

  it('refuses a name that now answers with a private address', async () => {
    dns.answer = [{ address: '93.184.216.34', family: 4 }, { address: '::ffff:7f00:1', family: 6 }]
    expect((await ask(true)).err?.message).toMatch('private address')
    dns.answer = [{ address: '10.0.0.5', family: 4 }]
    expect((await ask(false)).err?.message).toMatch('private address')
  })
})
