// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import crypto from 'node:crypto'
import { isoCBOR } from '@simplewebauthn/server/helpers'

// A software authenticator (ES256) runs the real register → sign-in round trip through passkeys.ts.

const store = new Map<string, string>()
vi.mock('@/lib/shared/redis', () => ({
  default: {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => (store.set(k, v), 'OK'),
    del: async (k: string) => Number(store.delete(k)),
  },
}))

type Row = { id: string; admin_id: string; credential_id: string; public_key: Buffer; counter: number; transports: string; rp_id: string; name: string }
const rows: Row[] = []
vi.mock('@/lib/shared/db', () => ({
  queryMany: async (sql: string, p: string[]) => rows.filter(r => r.admin_id === p[0] && r.rp_id === p[1]).map(r => ({ credential_id: r.credential_id, transports: JSON.parse(r.transports) })),
  queryOne: async (sql: string, p: any[]) => {
    if (sql.includes('INSERT INTO admin_passkeys')) {
      const id = crypto.randomUUID()
      rows.push({ id, admin_id: p[0], credential_id: p[1], public_key: p[2], counter: p[3], transports: p[4], rp_id: p[8], name: p[9] })
      return { id }
    }
    if (sql.includes('WHERE credential_id = $1')) {
      const r = rows.find(x => x.credential_id === p[0] && x.rp_id === p[1])
      return r ? { ...r, transports: JSON.parse(r.transports) } : null
    }
    return null
  },
  query: async (sql: string, p: any[]) => {
    const r = rows.find(x => x.id === p[0])
    if (r) r.counter = p[1]
  },
}))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'jeffistores.in' }))

import { relyingPartyFor, controllerRelyingParty, passkeyRegistrationOptions, verifyPasskeyRegistration, passkeyAuthenticationOptions, verifyPasskeyAuthentication } from '@/lib/auth/passkeys'

const ADMIN = 'f1d1c241-c1a1-44eb-b62b-d3c5eee56eea'
const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url')
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest()

/** A platform authenticator with one key, enough to sign a registration and assertions. */
function authenticator() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const credId = crypto.randomBytes(32)
  const cose = isoCBOR.encode(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]) as never)
  let signCount = 0
  let userHandle: Buffer | null = null
  return {
    register(options: any, origin: string) {
      userHandle = Buffer.from(options.user.id, 'base64url')
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false }))
      const authData = Buffer.concat([sha(options.rp.id), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, 32]), credId, Buffer.from(cose)])
      const attestationObject = isoCBOR.encode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]) as never)
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), attestationObject: b64u(attestationObject), transports: ['internal'] } }
    },
    assert(options: any, origin: string) {
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }))
      const authData = Buffer.concat([sha(options.rpId), Buffer.from([0x05]), Buffer.from([0, 0, 0, signCount])])
      const signature = crypto.sign('sha256', Buffer.concat([authData, sha(clientData)]), privateKey)
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(signature), userHandle: userHandle ? b64u(userHandle) : undefined } }
    },
  }
}

const headers = (host: string) => new Headers({ host })

beforeEach(() => {
  store.clear()
  rows.length = 0
})

describe('relyingPartyFor', () => {
  it('uses the root for the platform admin, keeps a store host to itself and never signs admins in on the controller', () => {
    expect(relyingPartyFor(headers('admin.jeffistores.in'))).toMatchObject({ rpID: 'jeffistores.in', origin: 'https://admin.jeffistores.in' })
    expect(relyingPartyFor(headers('controller.jeffistores.in'))).toBeNull()
    expect(controllerRelyingParty(headers('controller.jeffistores.in'))).toMatchObject({ rpID: 'controller.jeffistores.in', origin: 'https://controller.jeffistores.in' })
    expect(controllerRelyingParty(headers('admin.jeffistores.in'))).toBeNull()
    expect(relyingPartyFor(headers('admin-acme.jeffistores.in'))?.rpID).toBe('admin-acme.jeffistores.in')
    expect(relyingPartyFor(headers('acme.jeffistores.in'))).toBeNull()
  })

  it('makes each local host its own relying party', () => {
    expect(relyingPartyFor(headers('localhost:3000'))).toMatchObject({ rpID: 'localhost', origin: 'http://localhost:3000' })
    expect(relyingPartyFor(headers('admin.localhost:3000'))).toMatchObject({ rpID: 'admin.localhost', origin: 'http://admin.localhost:3000' })
  })
})

describe.each(['localhost:3000', 'admin.localhost:3000'])('a passkey on %s', host => {
  it('registers, then signs in username-less and as a second factor', async () => {
    const rp = relyingPartyFor(headers(host))!
    const device = authenticator()
    const reg = await passkeyRegistrationOptions({ adminId: ADMIN, userName: 'owner@example.com', displayName: 'Owner', rp })
    const saved = await verifyPasskeyRegistration({ adminId: ADMIN, challengeId: reg.challengeId, response: device.register(reg.options, rp.origin), name: 'Mac', rp })
    expect(saved).toMatchObject({ ok: true })

    const first = await passkeyAuthenticationOptions({ rp, userVerification: 'preferred' })
    const who = await verifyPasskeyAuthentication({ rp, challengeId: first!.challengeId, response: device.assert(first!.options, rp.origin) })
    expect(who).toMatchObject({ ok: true, adminId: ADMIN, userVerified: true })

    const second = await passkeyAuthenticationOptions({ rp, adminId: ADMIN, userVerification: 'preferred' })
    expect(await verifyPasskeyAuthentication({ rp, adminId: ADMIN, challengeId: second!.challengeId, response: device.assert(second!.options, rp.origin) })).toMatchObject({ ok: true })
  })

  it('refuses a replayed challenge and an assertion made for another origin', async () => {
    const rp = relyingPartyFor(headers(host))!
    const device = authenticator()
    const reg = await passkeyRegistrationOptions({ adminId: ADMIN, userName: 'o@e.com', displayName: 'O', rp })
    await verifyPasskeyRegistration({ adminId: ADMIN, challengeId: reg.challengeId, response: device.register(reg.options, rp.origin), name: 'Mac', rp })
    const o = await passkeyAuthenticationOptions({ rp, userVerification: 'preferred' })
    const good = device.assert(o!.options, rp.origin)
    expect((await verifyPasskeyAuthentication({ rp, challengeId: o!.challengeId, response: good })).ok).toBe(true)
    expect((await verifyPasskeyAuthentication({ rp, challengeId: o!.challengeId, response: good })).ok).toBe(false)
    const o2 = await passkeyAuthenticationOptions({ rp, userVerification: 'preferred' })
    expect((await verifyPasskeyAuthentication({ rp, challengeId: o2!.challengeId, response: device.assert(o2!.options, 'http://evil.localhost:3000') })).ok).toBe(false)
  })
})
