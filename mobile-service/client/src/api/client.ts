import { Platform } from 'react-native'
import { appVersion } from '../lib/appVersion'
import * as SecureStore from 'expo-secure-store'
import { currentLocale } from '../i18n/store'
import { getTranslations } from '../i18n'

// The mobile backend (mobile-service pod). Override for a local run: EXPO_PUBLIC_API_URL=http://<mac-ip>:3103
export const BASE_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://mobile.jeffistores.in').replace(/\/$/, '')

// Names the app and its OS in sessions and logs, instead of the bare okhttp/CFNetwork agent.
export const APP_USER_AGENT = `JeffiStoresApp/${appVersion().version}${appVersion().build ? `+${appVersion().build}` : ''} (${Platform.OS === 'ios' ? 'iOS' : 'Android'} ${Platform.Version})`

/** On every call: who is calling, and the app's language, which mobile-service hands on so server text comes back in it. */
export const appHeaders = (): Record<string, string> => ({ 'User-Agent': APP_USER_AGENT, 'Accept-Language': currentLocale() })

/** Which account a session belongs to: a customer, or a business (a separate account, as on the web). */
export type AuthPortal = 'customer' | 'business'
let portal: AuthPortal = 'customer'

// Each store keeps its own session, so the app can switch between them without signing in again.
const TOKEN_KEY: Record<AuthPortal, string> = { customer: 'auth_token', business: 'auth_token_business' }
const PORTAL_KEY = 'auth_portal'

export async function getStoredToken(p: AuthPortal = portal): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY[p])
}

export async function storeToken(token: string, p: AuthPortal = portal): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY[p], token)
}

export async function clearToken(p: AuthPortal = portal): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY[p])
}

export const getAuthPortal = () => portal

export async function loadAuthPortal(): Promise<AuthPortal> {
  portal = (await SecureStore.getItemAsync(PORTAL_KEY)) === 'business' ? 'business' : 'customer'
  // Builds before the store switch kept the one session, business or not, under the customer key.
  if (portal === 'business' && !(await SecureStore.getItemAsync(TOKEN_KEY.business))) {
    const legacy = await SecureStore.getItemAsync(TOKEN_KEY.customer)
    if (legacy) {
      await SecureStore.setItemAsync(TOKEN_KEY.business, legacy)
      await SecureStore.deleteItemAsync(TOKEN_KEY.customer)
    }
  }
  return portal
}

export async function setAuthPortal(next: AuthPortal): Promise<void> {
  portal = next
  if (next === 'business') await SecureStore.setItemAsync(PORTAL_KEY, next)
  else await SecureStore.deleteItemAsync(PORTAL_KEY)
}

/** Bearer for the stored session; a business session also names its portal, as the web's business pages do. */
export async function authHeaders(token?: string | null): Promise<Record<string, string>> {
  const t = token !== undefined ? token : await getStoredToken()
  if (!t) return {}
  return portal === 'business' ? { Authorization: `Bearer ${t}`, 'X-Auth-Portal': 'business' } : { Authorization: `Bearer ${t}` }
}

/**
 * A failed call's words for the shopper. Storefront routes put them, already in the app's language, in `error`;
 * mobile-service answers `{ error: 'not_found', message }`, a code for code and a message for people.
 */
// i18n-keys: mobile.errors.*
export function errorText(body: unknown, status: number): string {
  const b = (body ?? {}) as { error?: unknown; message?: unknown }
  const error = typeof b.error === 'string' ? b.error : ''
  if (typeof b.message === 'string' && b.message && (!error || /^[a-z]+(_[a-z]+)*$/.test(error))) return b.message
  if (error) return error
  return getTranslations('mobile.errors')(status >= 500 ? 'server' : 'request', { status })
}

/** A failure's machine code, upper case (ACCOUNT_EXISTS): `code`, or a snake-case `error` beside a message. */
export function errorCode(body: unknown): string | undefined {
  const b = (body ?? {}) as { error?: unknown; message?: unknown; code?: unknown }
  if (typeof b.code === 'string' && b.code) return b.code.toUpperCase()
  if (typeof b.error === 'string' && /^[a-z]+(_[a-z]+)*$/.test(b.error) && typeof b.message === 'string' && b.message) return b.error.toUpperCase()
  return undefined
}

/** For helpers that hand the body back: on a failure, a coded `error` gives way to the server's message. */
export function readableBody<T extends object>(data: T, ok: boolean): T {
  const b = data as { error?: unknown; message?: unknown }
  if (ok || typeof b.error !== 'string' || !/^[a-z]+(_[a-z]+)*$/.test(b.error) || typeof b.message !== 'string' || !b.message) return data
  return { ...data, code: b.error, error: b.message }
}

/** fetch() that fails with words: a dropped connection throws a TypeError, kept as one, in the app's language. */
export async function appFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (e) {
    if (e instanceof TypeError) throw Object.assign(new TypeError(getTranslations('mobile.errors')('network')), { cause: e })
    throw e
  }
}

export async function api<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, ...rest } = options

  const res = await appFetch(`${BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...appHeaders(),
      // This build sizes its own images (useImageSource); older ones get them sized by mobile-service.
      'X-Jeffi-Image-Sizing': 'client',
      ...(await authHeaders(token)),
      ...(rest.headers as Record<string, string> | undefined),
    },
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw Object.assign(new Error(errorText(err, res.status)), { status: res.status, code: errorCode(err) })
  }

  return res.json()
}
