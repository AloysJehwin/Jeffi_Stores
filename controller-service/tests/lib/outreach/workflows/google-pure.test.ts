import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({}) }))

import { attachmentsOf, buildMime } from '@controller/lib/outreach/workflows/nodes/gmail'
import { freeSlots, minutesOfDay, parseWhen, zonedToInstant } from '@controller/lib/outreach/workflows/nodes/calendar-time'
import { GoogleTokenError, googleAuthFrom, mintGoogleToken, parseServiceAccountKey, SCOPES, signJwt, validScopes } from '@controller/lib/outreach/workflows/nodes/google-token'

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KEY = JSON.stringify({ client_email: 'sa@example.iam.gserviceaccount.com', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) })
const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString())

describe('google token', () => {
  it('signs a verifiable JWT with the scope and an optional sub', () => {
    const acct = parseServiceAccountKey(KEY)
    const jwt = signJwt(acct, 1000, SCOPES.gmailSend, 'boss@example.com')
    const [h, c, s] = jwt.split('.')
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(pair.publicKey, Buffer.from(s, 'base64url'))).toBe(true)
    expect(claimsOf(jwt)).toMatchObject({ iss: acct.client_email, sub: 'boss@example.com', scope: SCOPES.gmailSend, iat: 1000, exp: 4600 })
    expect(claimsOf(signJwt(acct, 1000))).not.toHaveProperty('sub')
  })

  it('rejects bad keys and foreign token hosts', () => {
    expect(() => parseServiceAccountKey('nope')).toThrow()
    expect(() => parseServiceAccountKey(JSON.stringify({ client_email: 'a', private_key: 'x' }))).toThrow()
    expect(() => parseServiceAccountKey(JSON.stringify({ client_email: 'a', private_key: 'PRIVATE KEY', token_uri: 'https://evil.example/token' }))).toThrow()
  })

  it('builds auth per kind and refuses others', () => {
    expect(googleAuthFrom('google_service_account', [KEY], 'u@example.com')).toMatchObject({ kind: 'service_account', actAs: 'u@example.com' })
    expect(googleAuthFrom('google_oauth_refresh', ['id', 'sec', 'rt'])).toMatchObject({ kind: 'refresh', refreshToken: 'rt' })
    expect(() => googleAuthFrom('google_oauth_refresh', ['id'])).toThrow()
    expect(() => googleAuthFrom('bearer', ['x'])).toThrow()
  })

  it('mints with the jwt-bearer grant and the refresh grant', async () => {
    const post = vi.fn(async () => ({ status: 200, body: JSON.stringify({ access_token: 'tok', expires_in: 3599 }) }))
    const sa = await mintGoogleToken(googleAuthFrom('google_service_account', [KEY]), [SCOPES.calendarEvents], new Date(5000), post)
    expect(sa).toEqual({ token: 'tok', ttlS: 3599 })
    expect(String((post.mock.calls[0] as unknown[])[1])).toContain('jwt-bearer')
    await mintGoogleToken(googleAuthFrom('google_oauth_refresh', ['id', 'sec', 'rt']), [], new Date(5000), post)
    expect(String((post.mock.calls[1] as unknown[])[1])).toContain('grant_type=refresh_token')
  })

  it('throws GoogleTokenError without a token', async () => {
    const post = async () => ({ status: 400, body: '{"error":"invalid_grant"}' })
    await expect(mintGoogleToken(googleAuthFrom('google_oauth_refresh', ['id', 'sec', 'rt']), [], new Date(), post)).rejects.toBeInstanceOf(GoogleTokenError)
  })

  it('accepts only googleapis scopes', () => {
    expect(validScopes(SCOPES.sheets)).toBe(true)
    expect(validScopes('https://evil.example/x')).toBe(false)
  })
})

describe('calendar time', () => {
  it('parses wall-clock times in a zone and offsets as written', () => {
    expect(parseWhen('2027-01-05T10:00', 'Asia/Kolkata')).toBe(Date.parse('2027-01-05T04:30:00Z'))
    expect(parseWhen('2027-01-05T10:00:00Z', 'Asia/Kolkata')).toBe(Date.parse('2027-01-05T10:00:00Z'))
    expect(parseWhen('soon', 'Asia/Kolkata')).toBeNaN()
  })

  it('reads times of day', () => {
    expect(minutesOfDay('09:30')).toBe(570)
    expect(minutesOfDay('24:00')).toBe(1440)
    expect(minutesOfDay('25:00')).toBeNull()
  })

  it('finds free slots inside work hours, skipping busy time and days off', () => {
    const tz = 'Asia/Kolkata'
    const from = zonedToInstant(2027, 1, 4, 0, 0, tz) // a Monday
    const busy: [number, number][] = [[zonedToInstant(2027, 1, 4, 10, 0, tz), zonedToInstant(2027, 1, 4, 11, 0, tz)]]
    const slots = freeSlots({ busy, from, days: 2, tz, workStart: 600, workEnd: 720, workDays: ['mon', 'tue'], slotMinutes: 30, count: 3 })
    expect(slots.map(s => s.start)).toEqual([zonedToInstant(2027, 1, 4, 11, 0, tz), zonedToInstant(2027, 1, 4, 11, 30, tz), zonedToInstant(2027, 1, 5, 10, 0, tz)])
    expect(freeSlots({ busy: [], from, days: 1, tz, workStart: 600, workEnd: 720, workDays: ['sat'], slotMinutes: 30, count: 3 })).toEqual([])
  })

  it('honours notBefore', () => {
    const tz = 'UTC'
    const from = Date.UTC(2027, 0, 4)
    const s = freeSlots({ busy: [], from, days: 0, tz, workStart: 540, workEnd: 600, workDays: ['mon'], slotMinutes: 30, count: 5, notBefore: Date.UTC(2027, 0, 4, 9, 30) })
    expect(s).toHaveLength(1)
    expect(s[0].start).toBe(Date.UTC(2027, 0, 4, 9, 30))
  })
})

describe('gmail mime', () => {
  const decode = (mime: string) => Buffer.from(mime.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString()

  it('builds a plain message and strips line breaks from headers', () => {
    const m = buildMime({ to: ['a@example.com'], cc: ['c@example.com'], subject: 'Hi\r\nBcc: x@evil.example', body: 'Hello' })
    expect(m).toContain('To: a@example.com')
    expect(m).toContain('Cc: c@example.com')
    expect(m).not.toMatch(/\r\nBcc:/)
    expect(decode(m)).toBe('Hello')
  })

  it('encodes a non-ASCII subject and sets html type', () => {
    const m = buildMime({ to: ['a@example.com'], subject: 'नमस्ते', body: '<b>x</b>', html: true })
    expect(m).toContain('Subject: =?UTF-8?B?')
    expect(m).toContain('text/html')
  })

  it('wraps attachments in multipart', () => {
    const files = attachmentsOf([{ filename: 'a.txt', content: 'hello', mimeType: 'text/plain' }])
    const m = buildMime({ to: ['a@example.com'], subject: 's', body: 'b', attachments: files, boundary: 'BND' })
    expect(m).toContain('multipart/mixed; boundary="BND"')
    expect(m).toContain('filename="a.txt"')
    expect(m.trimEnd().endsWith('--BND--')).toBe(true)
  })

  it('checks attachments', () => {
    expect(attachmentsOf('')).toEqual([])
    expect(() => attachmentsOf('{bad')).toThrow()
    expect(() => attachmentsOf([{ filename: 'a' }])).toThrow()
    expect(() => attachmentsOf(Array.from({ length: 6 }, () => ({ filename: 'a', content: 'x' })))).toThrow()
    expect(attachmentsOf([{ filename: 'a/b.txt', content: 'x' }])[0].filename).toBe('a_b.txt')
  })
})
