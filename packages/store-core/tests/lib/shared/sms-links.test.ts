import { describe, it, expect } from 'vitest'
import { SMS_LINK_HEADER, imgHostHome, smsLinkCode, smsLinkUrl } from '@/lib/shared/sms-links'

describe('sms-links', () => {
  it('builds links under the JEFFIS prefix', () => {
    expect(SMS_LINK_HEADER).toBe('JEFFIS')
    expect(smsLinkUrl('https://img.jeffistores.in/', 'Ab3dE9xY')).toBe('https://img.jeffistores.in/JEFFIS/Ab3dE9xY')
  })

  it('reads the code under the prefix, the bare prefix as empty, and anything else as null', () => {
    expect(smsLinkCode('/JEFFIS/Ab3dE9xY')).toBe('Ab3dE9xY')
    expect(smsLinkCode('/JEFFIS/Ab3dE9xY/')).toBe('Ab3dE9xY')
    expect(smsLinkCode('/JEFFIS')).toBe('')
    expect(smsLinkCode('/JEFFIS/')).toBe('')
    expect(smsLinkCode('/Ab3dE9xY')).toBeNull()
    expect(smsLinkCode('/jeffis/Ab3dE9xY')).toBeNull()
    expect(smsLinkCode('/JEFFIS/a!b')).toBeNull()
    expect(smsLinkCode('/JEFFIS/a/b')).toBeNull()
  })

  it('lands on the platform site behind the img host', () => {
    expect(imgHostHome('img.jeffistores.in')).toBe('https://jeffistores.in/')
    expect(imgHostHome('img.jeffistores.in, proxy')).toBe('https://jeffistores.in/')
    expect(imgHostHome('img.localhost', '3000')).toBe('http://localhost:3000/')
    expect(imgHostHome('img.localhost:3000', '3010')).toBe('http://localhost:3000/')
  })
})
