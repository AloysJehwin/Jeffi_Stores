import 'server-only'
import crypto from 'crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import redis from '@/lib/shared/redis'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { isControllerHost, isTenantAdminHost } from '@/lib/tenancy/admin-host'

// Admin passkeys (WebAuthn). The platform admin and controller hosts share the root as relying party, so one
// passkey signs in on both (locally each *.localhost host is its own); a store's admin host is its own relying party. The expected origin is the request's own
// admin host, and only admin hosts get one, so an assertion made on any other page under the root never verifies.

const CHALLENGE_TTL_S = 300

export interface RelyingParty {
  rpID: string
  origin: string
  rpName: string
}

export interface PasskeyRow {
  id: string
  name: string
  created_at: string
  last_used_at: string | null
  device_type: string | null
  backed_up: boolean
  rp_id: string
  transports: string[]
}

type Pending = { challenge: string; kind: 'register' | 'authenticate'; adminId?: string; rpID: string; origin: string; uv: boolean }

/** The relying party for this request's host; null on a host that never signs admins in. */
export function relyingPartyFor(headers: Headers, rpName = 'Admin'): RelyingParty | null {
  const rawHost = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim().toLowerCase()
  const hostname = rawHost.replace(/:\d+$/, '')
  if (!hostname) return null
  const local = hostname === 'localhost' || hostname.endsWith('.localhost')
  const root = local ? 'localhost' : ROOT_DOMAIN
  const platform = hostname === `admin.${root}` || isControllerHost(hostname) || hostname === 'localhost'
  if (!platform && !isTenantAdminHost(hostname)) return null
  const proto = (headers.get('x-forwarded-proto') || '').split(',')[0].trim() || (local ? 'http' : 'https')
  // Browsers refuse 'localhost' as the RP ID of admin.localhost, so locally each host is its own relying party.
  return { rpID: platform && !local ? root : hostname, origin: `${proto}://${rawHost}`, rpName: rpName.slice(0, 64) || 'Admin' }
}

async function putChallenge(p: Pending): Promise<string> {
  const id = crypto.randomBytes(16).toString('hex')
  await redis.set(`webauthn:${id}`, JSON.stringify(p), 'EX', CHALLENGE_TTL_S)
  return id
}

/** Single use: read and delete. */
async function takeChallenge(id: unknown): Promise<Pending | null> {
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return null
  const key = `webauthn:${id}`
  // GETDEL: a challenge verifies once even under concurrent replays.
  const raw: string | null = typeof redis.getdel === 'function' ? await redis.getdel(key) : await redis.get(key).then(async (v: string | null) => (await redis.del(key), v))
  if (!raw) return null
  try {
    return JSON.parse(raw) as Pending
  } catch {
    return null
  }
}

export function cleanPasskeyName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
  return s || 'Passkey'
}

const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export async function listPasskeys(adminId: string): Promise<PasskeyRow[]> {
  const rows = await queryMany<PasskeyRow>(
    `SELECT id::text, name, created_at, last_used_at, device_type, backed_up, rp_id, transports
       FROM admin_passkeys WHERE admin_id = $1 ORDER BY created_at`,
    [adminId]
  )
  return (rows || []).map(r => ({ ...r, transports: asStrings(r.transports) }))
}

/** All of an admin's passkeys, or only those usable with one relying party. */
export async function countPasskeys(adminId: string, rpID?: string): Promise<number> {
  const r = rpID
    ? await queryOne<{ n: number | string }>(`SELECT count(*)::int AS n FROM admin_passkeys WHERE admin_id = $1 AND rp_id = $2`, [adminId, rpID])
    : await queryOne<{ n: number | string }>(`SELECT count(*)::int AS n FROM admin_passkeys WHERE admin_id = $1`, [adminId])
  return Number(r?.n) || 0
}

export async function renamePasskey(adminId: string, id: string, name: unknown): Promise<boolean> {
  const r = await queryOne<{ id: string }>(`UPDATE admin_passkeys SET name = $3 WHERE id = $2 AND admin_id = $1 RETURNING id::text`, [adminId, id, cleanPasskeyName(name)])
  return !!r
}

export async function deletePasskey(adminId: string, id: string): Promise<{ name: string } | null> {
  return queryOne<{ name: string }>(`DELETE FROM admin_passkeys WHERE id = $2 AND admin_id = $1 RETURNING name`, [adminId, id])
}

export async function passkeyRegistrationOptions(args: {
  adminId: string
  userName: string
  displayName: string
  rp: RelyingParty
}): Promise<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }> {
  const { adminId, rp } = args
  const existing = await queryMany<{ credential_id: string; transports: unknown }>(
    `SELECT credential_id, transports FROM admin_passkeys WHERE admin_id = $1 AND rp_id = $2`,
    [adminId, rp.rpID]
  )
  const options = await generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: args.userName,
    userDisplayName: args.displayName,
    // The user handle is the admin id, so a username-less sign-in names its account.
    userID: new TextEncoder().encode(adminId),
    attestationType: 'none',
    excludeCredentials: (existing || []).map(c => ({ id: c.credential_id, transports: asStrings(c.transports) })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  })
  const challengeId = await putChallenge({ challenge: options.challenge, kind: 'register', adminId, rpID: rp.rpID, origin: rp.origin, uv: false })
  return { challengeId, options }
}

export async function verifyPasskeyRegistration(args: {
  adminId: string
  challengeId: unknown
  response: unknown
  name: unknown
  rp: RelyingParty
}): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const { adminId, rp } = args
  const pending = await takeChallenge(args.challengeId)
  if (!pending || pending.kind !== 'register' || pending.adminId !== adminId || pending.rpID !== rp.rpID || pending.origin !== rp.origin) {
    return { ok: false, error: 'This passkey request expired. Try again.' }
  }
  let v: Awaited<ReturnType<typeof verifyRegistrationResponse>>
  try {
    v = await verifyRegistrationResponse({
      response: args.response as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: false,
    })
  } catch (err) {
    console.warn('[passkeys] registration not verified:', (err as Error)?.message)
    return { ok: false, error: 'The passkey could not be verified. Try again.' }
  }
  if (!v.verified) return { ok: false, error: 'The passkey could not be verified. Try again.' }
  const { credential, credentialDeviceType, credentialBackedUp, aaguid } = v.registrationInfo
  const name = cleanPasskeyName(args.name)
  const row = await queryOne<{ id: string }>(
    `INSERT INTO admin_passkeys (admin_id, credential_id, public_key, counter, transports, device_type, backed_up, aaguid, rp_id, name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (credential_id) DO NOTHING
     RETURNING id::text`,
    [
      adminId,
      credential.id,
      Buffer.from(credential.publicKey),
      credential.counter || 0,
      JSON.stringify(credential.transports || []),
      credentialDeviceType || null,
      !!credentialBackedUp,
      aaguid || null,
      rp.rpID,
      name,
    ]
  )
  if (!row) return { ok: false, error: 'This passkey is already registered.' }
  return { ok: true, id: row.id, name }
}

/** adminId set: a second-factor or step-up check limited to that admin's passkeys. Unset: username-less sign-in. */
export async function passkeyAuthenticationOptions(args: {
  rp: RelyingParty
  adminId?: string
  userVerification: 'required' | 'preferred'
}): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON } | null> {
  const { rp, adminId } = args
  let allowCredentials: { id: string; transports?: string[] }[] | undefined
  if (adminId) {
    const creds = await queryMany<{ credential_id: string; transports: unknown }>(
      `SELECT credential_id, transports FROM admin_passkeys WHERE admin_id = $1 AND rp_id = $2`,
      [adminId, rp.rpID]
    )
    if (!creds?.length) return null
    allowCredentials = creds.map(c => ({ id: c.credential_id, transports: asStrings(c.transports) }))
  }
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, allowCredentials, userVerification: args.userVerification })
  const challengeId = await putChallenge({
    challenge: options.challenge,
    kind: 'authenticate',
    adminId,
    rpID: rp.rpID,
    origin: rp.origin,
    uv: args.userVerification === 'required',
  })
  return { challengeId, options }
}

function userHandleOf(resp: AuthenticationResponseJSON): string | null {
  const h = resp?.response?.userHandle
  if (!h || typeof h !== 'string') return null
  try {
    return Buffer.from(h, 'base64url').toString('utf8')
  } catch {
    return null
  }
}

export async function verifyPasskeyAuthentication(args: {
  rp: RelyingParty
  challengeId: unknown
  response: unknown
  adminId?: string
}): Promise<{ ok: true; adminId: string; passkeyId: string; name: string; userVerified: boolean } | { ok: false; error: string }> {
  const { rp } = args
  const fail = (error = 'That passkey could not be verified.') => ({ ok: false as const, error })
  const pending = await takeChallenge(args.challengeId)
  if (!pending || pending.kind !== 'authenticate' || pending.rpID !== rp.rpID || pending.origin !== rp.origin) return fail('This passkey request expired. Try again.')
  if ((pending.adminId || null) !== (args.adminId || null)) return fail()
  const resp = args.response as AuthenticationResponseJSON
  if (!resp || typeof resp.id !== 'string' || !resp.id) return fail()
  const cred = await queryOne<{ id: string; admin_id: string; credential_id: string; public_key: Buffer; counter: string | number; transports: unknown; name: string }>(
    `SELECT id::text, admin_id::text, credential_id, public_key, counter, transports, name
       FROM admin_passkeys WHERE credential_id = $1 AND rp_id = $2`,
    [resp.id, rp.rpID]
  )
  if (!cred) return fail('This passkey is not registered here.')
  if (pending.adminId && cred.admin_id !== pending.adminId) return fail()
  const handle = userHandleOf(resp)
  if (handle && handle !== cred.admin_id) return fail()
  let v: Awaited<ReturnType<typeof verifyAuthenticationResponse>>
  try {
    v = await verifyAuthenticationResponse({
      response: resp,
      expectedChallenge: pending.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      credential: { id: cred.credential_id, publicKey: new Uint8Array(cred.public_key), counter: Number(cred.counter) || 0, transports: asStrings(cred.transports) },
      requireUserVerification: pending.uv,
    })
  } catch (err) {
    // The page only says the passkey wasn't verified; the reason goes to the server log.
    console.warn('[passkeys] assertion not verified:', (err as Error)?.message)
    return fail()
  }
  if (!v.verified) return fail()
  await query(`UPDATE admin_passkeys SET counter = $2, backed_up = $3, last_used_at = now() WHERE id = $1`, [
    cred.id,
    v.authenticationInfo.newCounter,
    !!v.authenticationInfo.credentialBackedUp,
  ])
  return { ok: true, adminId: cred.admin_id, passkeyId: cred.id, name: cred.name, userVerified: !!v.authenticationInfo.userVerified }
}
