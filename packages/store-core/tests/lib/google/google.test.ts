import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/catalog/brand', () => ({ platformOAuthBaseUrl: () => 'https://platform.example' }))

import { authorizeUrl, exchangeCode, refreshAccessToken, googleClient, signTeamState, verifyTeamState, emailFromIdToken, teamRedirectUri, GoogleApiError } from '@/lib/google/oauth'
import { createEvent, cancelEvent, listUpcoming, eventOut } from '@/lib/google/calendar'
import { buildMime, encodeSubject, sendGmail, isEmail } from '@/lib/google/gmail'

const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'base-id'
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'base-secret'
  delete process.env.GOOGLE_TEAM_OAUTH_CLIENT_ID
  delete process.env.GOOGLE_TEAM_OAUTH_CLIENT_SECRET
  process.env.CRON_SECRET = 'state-key'
})
afterEach(() => vi.unstubAllGlobals())

describe('google oauth', () => {
  it('prefers the team client and falls back to the platform one', () => {
    expect(googleClient()).toEqual({ clientId: 'base-id', clientSecret: 'base-secret' })
    process.env.GOOGLE_TEAM_OAUTH_CLIENT_ID = 'team-id'
    process.env.GOOGLE_TEAM_OAUTH_CLIENT_SECRET = 'team-secret'
    expect(googleClient()).toEqual({ clientId: 'team-id', clientSecret: 'team-secret' })
    delete process.env.GOOGLE_OAUTH_CLIENT_ID
    delete process.env.GOOGLE_TEAM_OAUTH_CLIENT_ID
    expect(googleClient()).toBeNull()
  })

  it('builds the consent URL with offline access, consent and the three scopes', () => {
    const u = new URL(authorizeUrl({ redirectUri: 'https://x/cb', state: 's1' }))
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(u.searchParams.get('prompt')).toBe('consent')
    expect(u.searchParams.get('include_granted_scopes')).toBe('true')
    expect(u.searchParams.get('scope')).toContain('calendar.events')
    expect(u.searchParams.get('scope')).toContain('gmail.send')
    expect(u.searchParams.get('state')).toBe('s1')
  })

  it('refuses to build a URL without a client', () => {
    delete process.env.GOOGLE_OAUTH_CLIENT_ID
    expect(() => authorizeUrl({ redirectUri: 'x', state: 's' })).toThrow(GoogleApiError)
  })

  it('signs a state that carries the admin and tenant, and rejects tampering or other providers', () => {
    const s = signTeamState('a1', 't1', 'https://admin.example')
    expect(verifyTeamState(s)).toMatchObject({ adminId: 'a1', tenantId: 't1', provider: 'team_hub_google' })
    expect(verifyTeamState(s + 'x')).toBeNull()
    expect(verifyTeamState(null)).toBeNull()
  })

  it('redirects to the platform host', () => {
    expect(teamRedirectUri()).toBe('https://platform.example/api/admin/team-hub/google/callback')
  })

  it('exchanges a code for tokens, scopes and the id token email', async () => {
    const idToken = `h.${Buffer.from(JSON.stringify({ email: 'me@x.co' })).toString('base64url')}.s`
    fetchMock.mockResolvedValue(json({ refresh_token: 'r1', access_token: 'a1', scope: 'openid email', id_token: idToken }))
    const x = await exchangeCode('code', 'https://x/cb')
    expect(x).toEqual({ refreshToken: 'r1', accessToken: 'a1', scopes: ['openid', 'email'], email: 'me@x.co' })
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('grant_type=authorization_code')
  })

  it('errors when Google returns no refresh token or refuses', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'a' }))
    await expect(exchangeCode('c', 'u')).rejects.toMatchObject({ code: 'no_refresh_token' })
    fetchMock.mockResolvedValue(json({ error: 'invalid_grant' }, 400))
    await expect(exchangeCode('c', 'u')).rejects.toMatchObject({ status: 400, code: 'invalid_grant' })
  })

  it('refreshes an access token', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'new', expires_in: 3000 }))
    expect(await refreshAccessToken('r1')).toEqual({ accessToken: 'new', expiresIn: 3000 })
  })

  it('reads the email from an id token, or null', () => {
    expect(emailFromIdToken('garbage')).toBeNull()
    expect(emailFromIdToken(undefined)).toBeNull()
  })
})

describe('google calendar', () => {
  const m = { title: 'Sync', start: '2026-12-20T10:00:00Z', end: '2026-12-20T10:30:00Z', timezone: 'Asia/Kolkata', attendees: ['a@b.co'] }

  it('creates an event with attendees, a Meet request and invites sent', async () => {
    fetchMock.mockResolvedValue(json({ id: 'e1', summary: 'Sync', hangoutLink: 'https://meet.google.com/x', htmlLink: 'h', attendees: [{ email: 'a@b.co', responseStatus: 'needsAction' }] }))
    const ev = await createEvent('tok', m)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('sendUpdates=all')
    expect(url).toContain('conferenceDataVersion=1')
    const body = JSON.parse(init.body)
    expect(body.conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet')
    expect(body.attendees).toEqual([{ email: 'a@b.co' }])
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(ev).toMatchObject({ id: 'e1', meetUrl: 'https://meet.google.com/x' })
  })

  it('leaves the Meet request out when asked', async () => {
    fetchMock.mockResolvedValue(json({ id: 'e1' }))
    await createEvent('tok', { ...m, meet: false })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).conferenceData).toBeUndefined()
  })

  it('treats a gone event as cancelled', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 410 }))
    await expect(cancelEvent('tok', 'e1')).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
  })

  it('throws a GoogleApiError on a refusal', async () => {
    fetchMock.mockResolvedValue(json({ error: { status: 'PERMISSION_DENIED', message: 'no' } }, 403))
    await expect(createEvent('tok', m)).rejects.toMatchObject({ status: 403, code: 'PERMISSION_DENIED' })
  })

  it('lists upcoming events in start order, skipping cancelled ones', async () => {
    fetchMock.mockResolvedValue(json({ items: [{ id: '1', status: 'confirmed', start: { dateTime: 'd' } }, { id: '2', status: 'cancelled' }] }))
    const list = await listUpcoming('tok', { max: 5 })
    expect(list.map(e => e.id)).toEqual(['1'])
    expect(fetchMock.mock.calls[0][0]).toContain('orderBy=startTime')
  })

  it('maps the Meet link from conference entry points', () => {
    expect(eventOut({ id: 'e', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://meet/y' }] } }).meetUrl).toBe('https://meet/y')
  })
})

describe('google gmail', () => {
  it('encodes a non-ASCII subject as RFC 2047 and leaves ASCII alone', () => {
    expect(encodeSubject('Hello')).toBe('Hello')
    expect(encodeSubject('Café')).toMatch(/^=\?UTF-8\?B\?.+\?=$/)
  })

  it('strips line breaks from headers', () => {
    const mime = buildMime({ to: ['a@b.co'], subject: 'x\r\nBcc: evil@x.co', text: 'hi' })
    expect(mime.split('\r\n').some(l => l.startsWith('Bcc:'))).toBe(false)
  })

  it('builds plain and multipart messages with base64 UTF-8 bodies', () => {
    const plain = buildMime({ to: ['a@b.co'], subject: 's', text: 'café' })
    expect(plain).toContain('Content-Type: text/plain; charset="UTF-8"')
    expect(plain).toContain(Buffer.from('café').toString('base64'))
    const multi = buildMime({ to: ['a@b.co'], subject: 's', text: 't', html: '<b>t</b>', cc: ['c@d.co'] })
    expect(multi).toContain('multipart/alternative')
    expect(multi).toContain('Cc: c@d.co')
  })

  it('sends base64url raw mail through users/me', async () => {
    fetchMock.mockResolvedValue(json({ id: 'g1' }))
    expect(await sendGmail('tok', { to: ['a@b.co'], subject: 's', text: 't' })).toEqual({ id: 'g1' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('/users/me/messages/send')
    const raw = JSON.parse(init.body).raw
    expect(Buffer.from(raw, 'base64url').toString()).toContain('To: a@b.co')
  })

  it('rejects bad recipients before calling Google', async () => {
    await expect(sendGmail('tok', { to: ['nope'], subject: 's', text: 't' })).rejects.toMatchObject({ code: 'bad_recipient' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isEmail('a@b.co')).toBe(true)
  })
})
