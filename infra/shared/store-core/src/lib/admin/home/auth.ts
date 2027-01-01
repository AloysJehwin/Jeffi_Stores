import 'server-only'
import { cookies, headers } from 'next/headers'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { verifyToken } from '@/lib/auth/jwt'
import type { HomeAuth } from './snapshot'

/** Who is asking, read as the dashboard does (middleware headers first, then the session); null with no valid session. */
export async function homeAuth(): Promise<(HomeAuth & { displayName: string; lockedScopes?: string[] }) | null> {
  const [h, c] = await Promise.all([headers(), cookies()])
  const token = c.get(await adminCookieName())?.value
  const payload = token ? ((await verifyToken(token).catch(() => null)) as { displayName?: string; role?: string; scopes?: string[]; lockedScopes?: string[] } | null) : null
  if (!payload) return null
  let scopes: string[] = []
  try {
    scopes = JSON.parse(h.get('x-user-scopes') || '[]')
  } catch {
    scopes = []
  }
  if (!scopes.length && Array.isArray(payload.scopes)) scopes = payload.scopes
  return {
    role: h.get('x-user-role') || payload.role || '',
    scopes,
    displayName: payload.displayName || h.get('x-username') || '',
    lockedScopes: payload.lockedScopes,
  }
}
