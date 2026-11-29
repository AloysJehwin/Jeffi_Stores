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

// Passkeys (WebAuthn) for store admins (admin_passkeys) and controller members (controller_passkeys). The platform admin
// host uses the root as relying party (locally each *.localhost host is its own); a store's admin host and the controller
// host are each their own. The expected origin is the request's own host, so an assertion made on any other page under the
// root never verifies.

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

// Which credential table a ceremony belongs to: store admins or controller members. A challenge issued for one never
// verifies against the other.
type StoreKind = 'admin' | 'controller'
interface Store {
  kind: StoreKind
  table: 'admin_passkeys' | 'controller_passkeys'
  owner: 'admin_id' | 'user_id'
}
const ADMIN_STORE: Store = { kind: 'admin', table: 'admin_passkeys', owner: 'admin_id' }
const CONTROLLER_STORE: Store = { kind: 'controller', table: 'controller_passkeys', owner: 'user_id' }

// adminId = the credential owner (an admin, or a controller member when store = 'controller').
type Pending = { challenge: string; kind: 'register' | 'authenticate'; adminId?: string; rpID: string; origin: string; uv: boolean; store?: 'controller' }

/** The relying party for this request's host; null on a host that never signs admins in. */
export function relyingPartyFor(headers: Headers, rpName = 'Admin'): RelyingParty | null {
  const rawHost = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim().toLowerCase()
  const hostname = rawHost.replace(/:\d+$/, '')
  if (!hostname) return null
  const local = hostname === 'localhost' || hostname.endsWith('.localhost')
  const root = local ? 'localhost' : ROOT_DOMAIN
  const platform = hostname === `admin.${root}` || hostname === 'localhost'
  if (!platform && !isTenantAdminHost(hostname)) return null
  const proto = (headers.get('x-forwarded-proto') || '').split(',')[0].trim() || (local ? 'http' : 'https')
  // Browsers refuse 'localhost' as the RP ID of admin.localhost, so locally each host is its own relying party.
  return { rpID: platform && !local ? root : hostname, origin: `${proto}://${rawHost}`, rpName: rpName.slice(0, 64) || 'Admin' }
}

/** The controller's relying party: the controller host itself, so its passkeys never mix with the admin panel's. */
export function controllerRelyingParty(headers: Headers, rpName = 'Controller'): RelyingParty | null {
  const rawHost = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim().toLowerCase()
  const hostname = rawHost.replace(/:\d+$/, '')
  if (!hostname || !isControllerHost(hostname)) return null
  const local = hostname.endsWith('.localhost')
  const proto = (headers.get('x-forwarded-proto') || '').split(',')[0].trim() || (local ? 'http' : 'https')
  return { rpID: hostname, origin: `${proto}://${rawHost}`, rpName: rpName.slice(0, 64) || 'Controller' }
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

async function listFor(st: Store, ownerId: string): Promise<PasskeyRow[]> {
  const rows = await queryMany<PasskeyRow>(
    `SELECT id::text, name, created_at, last_used_at, device_type, backed_up, rp_id, transports
       FROM ${st.table} WHERE ${st.owner} = $1 ORDER BY created_at`,
    [ownerId]
  )
  return (rows || []).map(r => ({ ...r, transports: asStrings(r.transports) }))
}

async function countFor(st: Store, ownerId: string, rpID?: string): Promise<number> {
  const r = rpID
    ? await queryOne<{ n: number | string }>(`SELECT count(*)::int AS n FROM ${st.table} WHERE ${st.owner} = $1 AND rp_id = $2`, [ownerId, rpID])
    : await queryOne<{ n: number | string }>(`SELECT count(*)::int AS n FROM ${st.table} WHERE ${st.owner} = $1`, [ownerId])
  return Number(r?.n) || 0
}

async function renameFor(st: Store, ownerId: string, id: string, name: unknown): Promise<boolean> {
  const r = await queryOne<{ id: string }>(`UPDATE ${st.table} SET name = $3 WHERE id = $2 AND ${st.owner} = $1 RETURNING id::text`, [ownerId, id, cleanPasskeyName(name)])
  return !!r
}

async function deleteFor(st: Store, ownerId: string, id: string): Promise<{ name: string } | null> {
  return queryOne<{ name: string }>(`DELETE FROM ${st.table} WHERE id = $2 AND ${st.owner} = $1 RETURNING name`, [ownerId, id])
}

const storeTag = (st: Store) => (st.kind === 'controller' ? { store: 'controller' as const } : {})
const sameStore = (st: Store, p: Pending) => (p.store === 'controller') === (st.kind === 'controller')

async function registrationOptionsFor(
  st: Store,
  args: { ownerId: string; userName: string; displayName: string; rp: RelyingParty }
): Promise<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }> {
  const { ownerId, rp } = args
  const existing = await queryMany<{ credential_id: string; transports: unknown }>(
    `SELECT credential_id, transports FROM ${st.table} WHERE ${st.owner} = $1 AND rp_id = $2`,
    [ownerId, rp.rpID]
  )
  const options = await generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: args.userName,
    userDisplayName: args.displayName,
    // The user handle is the owner id, so a username-less sign-in names its account.
    userID: new TextEncoder().encode(ownerId),
    attestationType: 'none',
    excludeCredentials: (existing || []).map(c => ({ id: c.credential_id, transports: asStrings(c.transports) })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  })
  const challengeId = await putChallenge({ challenge: options.challenge, kind: 'register', adminId: ownerId, rpID: rp.rpID, origin: rp.origin, uv: false, ...storeTag(st) })
  return { challengeId, options }
}

async function verifyRegistrationFor(
  st: Store,
  args: { ownerId: string; challengeId: unknown; response: unknown; name: unknown; rp: RelyingParty }
): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const { ownerId, rp } = args
  const pending = await takeChallenge(args.challengeId)
  if (!pending || pending.kind !== 'register' || !sameStore(st, pending) || pending.adminId !== ownerId || pending.rpID !== rp.rpID || pending.origin !== rp.origin) {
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
    `INSERT INTO ${st.table} (${st.owner}, credential_id, public_key, counter, transports, device_type, backed_up, aaguid, rp_id, name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (credential_id) DO NOTHING
     RETURNING id::text`,
    [
      ownerId,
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

async function authenticationOptionsFor(
  st: Store,
  args: { rp: RelyingParty; ownerId?: string; userVerification: 'required' | 'preferred' }
): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON } | null> {
  const { rp, ownerId } = args
  let allowCredentials: { id: string; transports?: string[] }[] | undefined
  if (ownerId) {
    const creds = await queryMany<{ credential_id: string; transports: unknown }>(
      `SELECT credential_id, transports FROM ${st.table} WHERE ${st.owner} = $1 AND rp_id = $2`,
      [ownerId, rp.rpID]
    )
    if (!creds?.length) return null
    allowCredentials = creds.map(c => ({ id: c.credential_id, transports: asStrings(c.transports) }))
  }
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, allowCredentials, userVerification: args.userVerification })
  const challengeId = await putChallenge({
    challenge: options.challenge,
    kind: 'authenticate',
    adminId: ownerId,
    rpID: rp.rpID,
    origin: rp.origin,
    uv: args.userVerification === 'required',
    ...storeTag(st),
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

async function verifyAuthenticationFor(
  st: Store,
  args: { rp: RelyingParty; challengeId: unknown; response: unknown; ownerId?: string }
): Promise<{ ok: true; ownerId: string; passkeyId: string; name: string; userVerified: boolean } | { ok: false; error: string }> {
  const { rp } = args
  const fail = (error = 'That passkey could not be verified.') => ({ ok: false as const, error })
  const pending = await takeChallenge(args.challengeId)
  if (!pending || pending.kind !== 'authenticate' || !sameStore(st, pending) || pending.rpID !== rp.rpID || pending.origin !== rp.origin) return fail('This passkey request expired. Try again.')
  if ((pending.adminId || null) !== (args.ownerId || null)) return fail()
  const resp = args.response as AuthenticationResponseJSON
  if (!resp || typeof resp.id !== 'string' || !resp.id) return fail()
  const row = await queryOne<{ id: string; credential_id: string; public_key: Buffer; counter: string | number; transports: unknown; name: string } & Record<string, unknown>>(
    `SELECT id::text, ${st.owner}::text, credential_id, public_key, counter, transports, name
       FROM ${st.table} WHERE credential_id = $1 AND rp_id = $2`,
    [resp.id, rp.rpID]
  )
  if (!row) return fail('This passkey is not registered here.')
  const cred = { ...row, owner_id: String(row[st.owner] ?? '') }
  if (pending.adminId && cred.owner_id !== pending.adminId) return fail()
  const handle = userHandleOf(resp)
  if (handle && handle !== cred.owner_id) return fail()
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
  await query(`UPDATE ${st.table} SET counter = $2, backed_up = $3, last_used_at = now() WHERE id = $1`, [
    cred.id,
    v.authenticationInfo.newCounter,
    !!v.authenticationInfo.credentialBackedUp,
  ])
  return { ok: true, ownerId: cred.owner_id, passkeyId: cred.id, name: cred.name, userVerified: !!v.authenticationInfo.userVerified }
}

// ── Store admins (admin_passkeys) ──

export const listPasskeys = (adminId: string) => listFor(ADMIN_STORE, adminId)

/** All of an admin's passkeys, or only those usable with one relying party. */
export const countPasskeys = (adminId: string, rpID?: string) => countFor(ADMIN_STORE, adminId, rpID)

export const renamePasskey = (adminId: string, id: string, name: unknown) => renameFor(ADMIN_STORE, adminId, id, name)

export const deletePasskey = (adminId: string, id: string) => deleteFor(ADMIN_STORE, adminId, id)

export function passkeyRegistrationOptions(args: { adminId: string; userName: string; displayName: string; rp: RelyingParty }) {
  return registrationOptionsFor(ADMIN_STORE, { ...args, ownerId: args.adminId })
}

export function verifyPasskeyRegistration(args: { adminId: string; challengeId: unknown; response: unknown; name: unknown; rp: RelyingParty }) {
  return verifyRegistrationFor(ADMIN_STORE, { ...args, ownerId: args.adminId })
}

/** adminId set: a second-factor or step-up check limited to that admin's passkeys. Unset: username-less sign-in. */
export function passkeyAuthenticationOptions(args: { rp: RelyingParty; adminId?: string; userVerification: 'required' | 'preferred' }) {
  return authenticationOptionsFor(ADMIN_STORE, { rp: args.rp, ownerId: args.adminId, userVerification: args.userVerification })
}

export async function verifyPasskeyAuthentication(args: {
  rp: RelyingParty
  challengeId: unknown
  response: unknown
  adminId?: string
}): Promise<{ ok: true; adminId: string; passkeyId: string; name: string; userVerified: boolean } | { ok: false; error: string }> {
  const v = await verifyAuthenticationFor(ADMIN_STORE, { rp: args.rp, challengeId: args.challengeId, response: args.response, ownerId: args.adminId })
  if (!v.ok) return v
  const { ownerId, ...rest } = v
  return { ...rest, adminId: ownerId }
}

// ── Controller members (controller_passkeys) ──

export const controllerPasskeys = {
  list: (userId: string) => listFor(CONTROLLER_STORE, userId),
  count: (userId: string, rpID?: string) => countFor(CONTROLLER_STORE, userId, rpID),
  rename: (userId: string, id: string, name: unknown) => renameFor(CONTROLLER_STORE, userId, id, name),
  remove: (userId: string, id: string) => deleteFor(CONTROLLER_STORE, userId, id),
  registrationOptions: (a: { userId: string; userName: string; displayName: string; rp: RelyingParty }) =>
    registrationOptionsFor(CONTROLLER_STORE, { ownerId: a.userId, userName: a.userName, displayName: a.displayName, rp: a.rp }),
  verifyRegistration: (a: { userId: string; challengeId: unknown; response: unknown; name: unknown; rp: RelyingParty }) =>
    verifyRegistrationFor(CONTROLLER_STORE, { ownerId: a.userId, challengeId: a.challengeId, response: a.response, name: a.name, rp: a.rp }),
  /** userId set: that member's passkeys only (second factor, step-up). Unset: username-less sign-in. */
  authenticationOptions: (a: { rp: RelyingParty; userId?: string; userVerification: 'required' | 'preferred' }) =>
    authenticationOptionsFor(CONTROLLER_STORE, { rp: a.rp, ownerId: a.userId, userVerification: a.userVerification }),
  verifyAuthentication: async (a: { rp: RelyingParty; challengeId: unknown; response: unknown; userId?: string }) => {
    const v = await verifyAuthenticationFor(CONTROLLER_STORE, { rp: a.rp, challengeId: a.challengeId, response: a.response, ownerId: a.userId })
    if (!v.ok) return v
    const { ownerId, ...rest } = v
    return { ...rest, userId: ownerId }
  },
}
