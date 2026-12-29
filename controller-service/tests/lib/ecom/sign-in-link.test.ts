import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'

const m = vi.hoisted(() => ({ query: vi.fn(), short: vi.fn() }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: m.query }),
  normalizeOwnerPhone: (raw: string) => {
    const d = String(raw ?? '').replace(/\D/g, '')
    const local = d.length === 12 && d.startsWith('91') ? d.slice(2) : d
    return /^[6-9]\d{9}$/.test(local) ? { e164: `+91${local}`, local } : null
  },
  ownerPhoneE164: (raw: string) => {
    const s = String(raw ?? '').trim()
    const d = s.replace(/\D/g, '')
    if (!s.startsWith('+') || d.startsWith('91')) {
      const local = d.length === 12 && d.startsWith('91') ? d.slice(2) : d
      return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null
    }
    return /^[1-9]\d{7,14}$/.test(d) ? `+${d}` : null
  },
}))
vi.mock('@/lib/google-ads/ecom-presets', () => ({ ecomOrigin: () => 'https://ecom.jeffistores.in' }))
vi.mock('@/lib/messaging/short-links', () => ({ smsShortUrl: m.short }))

import {
  LINK_MAX_SENDS,
  countLinkSend,
  linkNext,
  linkSendTo,
  linkUsedUp,
  linkView,
  ownerSignInLink,
  ownerSignInPage,
  readSignInLink,
  signInNext,
} from '@controller/lib/ecom/sign-in-link'

const CLAIM = `/claim/abc123.${'x'.repeat(43)}`
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const inserted = () => m.query.mock.calls.find(c => String(c[0]).startsWith('INSERT'))!

describe('ownerSignInLink', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.query.mockResolvedValue({ rows: [] })
    m.short.mockImplementation(async (url: string) => `https://img.jeffistores.in/JEFFIS/s1?to=${encodeURIComponent(url)}`)
  })

  it('makes a short address carrying a random code: the number stays on the server', async () => {
    const out = await ownerSignInLink({ phone: '+91 98765 43210', next: '/dashboard/showcase/0f8c-41ab' })
    const target = m.short.mock.calls[0][0] as string
    expect(target).toMatch(/^https:\/\/ecom\.jeffistores\.in\/signin\?k=[\w-]{22}$/)
    for (const s of [target, out]) expect(s).not.toMatch(/9876543210|98765/)
    const code = new URL(target).searchParams.get('k')!
    const [sql, params] = inserted()
    expect(sql).toContain('owner_sign_in_links')
    // Only the code's hash is kept, never the code.
    expect(params).toEqual([sha(code), '+919876543210', expect.any(String), 30])
    expect(m.query.mock.calls[0][0]).toMatch(/^DELETE FROM owner_sign_in_links WHERE expires_at < now\(\)/)
  })

  it('gives the full address too, for a message that shortens its links itself', async () => {
    expect(await ownerSignInPage({ phone: '9876543210', next: CLAIM })).toMatch(/^https:\/\/ecom\.jeffistores\.in\/signin\?k=[\w-]{22}$/)
    expect(m.short).not.toHaveBeenCalled()
  })

  it('keeps the page to land on sealed: only the link itself opens it', async () => {
    const url = await ownerSignInPage({ phone: '9876543210', next: CLAIM })
    const code = new URL(url).searchParams.get('k')!
    const [, params] = inserted()
    expect(JSON.stringify(params)).not.toMatch(/claim|xxxx/)
    expect(params[2].length).toBeLessThanOrEqual(200)
    m.query.mockResolvedValue({ rows: [{ phone: '+919876543210', next_path: params[2], sends: 0 }] })
    expect((await readSignInLink(code))?.next).toBe(CLAIM)
    expect((await readSignInLink('z'.repeat(22)))?.next).toBeNull()
  })

  it('every link gets its own code', async () => {
    await ownerSignInLink({ phone: '9876543210' })
    await ownerSignInLink({ phone: '9876543210' })
    const [a, b] = m.short.mock.calls.map(c => new URL(c[0] as string).searchParams.get('k'))
    expect(a).not.toBe(b)
  })

  it('lands only under /dashboard or on a claim link', async () => {
    for (const next of ['/dashboard', '/dashboard/showcase/s-1?tenant=acme-ws', CLAIM]) expect(linkNext(next)).toBe(next)
    const foreign = ['https://evil.test/dashboard', '//evil.test', '/admin', '/dashboard/../admin', '/dashboard?next=//evil', '/claim/x', ' /dashboard']
    for (const next of foreign) expect(linkNext(next)).toBeNull()
    await ownerSignInLink({ phone: '9876543210', next: '//evil.test/dashboard' })
    expect(inserted()[1][2]).toBeNull()
  })

  it('a number it cannot read, or a failed save, gives the plain sign-in with the page to land on', async () => {
    await ownerSignInLink({ phone: 'call me', next: '/dashboard/showcase/s-1' })
    expect(m.query).not.toHaveBeenCalled()
    expect(m.short).toHaveBeenLastCalledWith('https://ecom.jeffistores.in/signin?next=%2Fdashboard%2Fshowcase%2Fs-1')
    m.query.mockRejectedValue(new Error('db down'))
    await ownerSignInLink({ phone: '9876543210', next: 'https://evil.test' })
    expect(m.short).toHaveBeenLastCalledWith('https://ecom.jeffistores.in/signin')
  })
})

describe('reading a link', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives the page the number masked, never whole', async () => {
    m.query.mockResolvedValue({ rows: [] })
    const code = new URL(await ownerSignInPage({ phone: '9876543210', next: '/dashboard' })).searchParams.get('k')!
    const next_path = inserted()[1][2]
    m.query.mockReset()
    m.query.mockResolvedValue({ rows: [{ phone: '+919876543210', next_path, sends: 2 }] })
    const link = await readSignInLink(code)
    expect(link).toEqual({ phone: '+919876543210', next: '/dashboard', sends: 2 })
    expect(m.query.mock.calls[0][0]).toContain('expires_at > now()')
    expect(m.query.mock.calls[0][1]).toEqual([sha(code)])
    const view = linkView(code, link!)
    expect(view).toEqual({ code, masked: '••••••3210', codes: true })
    expect(JSON.stringify(view)).not.toMatch(/98765|987654/)
  })

  it('a number abroad gets no code: the form asks for the email', async () => {
    m.query.mockResolvedValue({ rows: [{ phone: '+4915112345678', next_path: null, sends: 0 }] })
    const link = await readSignInLink('b'.repeat(22))
    expect(linkView('b'.repeat(22), link!)).toMatchObject({ masked: '••••••••5678', codes: false })
  })

  it('unknown, ended and malformed codes give nothing; a malformed one asks no database', async () => {
    m.query.mockResolvedValue({ rows: [] })
    expect(await readSignInLink('c'.repeat(22))).toBeNull()
    m.query.mockClear()
    for (const bad of [undefined, '', 'short', 'd'.repeat(23), 'e'.repeat(21) + '!']) expect(await readSignInLink(bad)).toBeNull()
    expect(m.query).not.toHaveBeenCalled()
  })

  it('a stored page it did not seal is dropped', async () => {
    m.query.mockResolvedValue({ rows: [{ phone: '+919876543210', next_path: 'https://evil.test', sends: 0 }] })
    expect((await readSignInLink('f'.repeat(22)))?.next).toBeNull()
  })
})

describe('the send limit', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives the number while fewer than ten codes went out, and asking counts nothing', async () => {
    m.query.mockResolvedValue({ rows: [{ phone: '+919876543210' }] })
    expect(await linkSendTo('g'.repeat(22))).toBe('+919876543210')
    const [sql, params] = m.query.mock.calls[0]
    expect(sql).toMatch(/^SELECT phone FROM owner_sign_in_links .* expires_at > now\(\) AND sends < \$2/)
    expect(params).toEqual([sha('g'.repeat(22)), LINK_MAX_SENDS])
    expect(m.query.mock.calls.some(c => /UPDATE/.test(String(c[0])))).toBe(false)
    m.query.mockResolvedValue({ rows: [] })
    expect(await linkSendTo('g'.repeat(22))).toBeNull()
    expect(LINK_MAX_SENDS).toBe(10)
    expect(linkUsedUp({ phone: '+919876543210', next: null, sends: 9 })).toBe(false)
    expect(linkUsedUp({ phone: '+919876543210', next: null, sends: 10 })).toBe(true)
  })

  it('counts a code once it went out', async () => {
    m.query.mockResolvedValue({ rows: [] })
    await countLinkSend('g'.repeat(22))
    const [sql, params] = m.query.mock.calls[0]
    expect(sql).toMatch(/^UPDATE owner_sign_in_links SET sends = sends \+ 1 WHERE code_hash = \$1/)
    expect(params).toEqual([sha('g'.repeat(22))])
  })

  it('reads and counts nothing for a malformed code', async () => {
    expect(await linkSendTo({ code: 'x' })).toBeNull()
    await countLinkSend('short')
    expect(m.query).not.toHaveBeenCalled()
  })
})

describe('signInNext', () => {
  it("also returns to a store preview's 'make this my store', which a link never does", () => {
    const take = `/store-preview/${'p'.repeat(22)}/take`
    expect(signInNext(take)).toBe(take)
    expect(linkNext(take)).toBeNull()
    expect(signInNext(CLAIM)).toBe(CLAIM)
    expect(signInNext(`/store-preview/${'p'.repeat(22)}`)).toBeNull()
  })
})
