import 'server-only'
import { WorkspaceError } from './errors'
import { resilientFetch } from '@jeffi/resilience'

// Authorized calls to Google. Errors become WorkspaceError with a fixed message: response bodies and
// file names are never logged or passed on.

const TIMEOUT_MS = 90_000

async function failure(res: Response): Promise<WorkspaceError> {
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] }
  } | null
  const reasons = [body?.error?.status, ...(body?.error?.errors ?? []).map(e => e.reason), ...(body?.error?.details ?? []).map(d => d.reason)].filter(Boolean).join(' ')
  if (res.status === 401) return new WorkspaceError('reconnect')
  if (res.status === 404) return new WorkspaceError('not_found')
  if (/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|insufficientScopes/i.test(reasons)) return new WorkspaceError('scope_missing')
  if (/SERVICE_DISABLED|accessNotConfigured/i.test(reasons)) return new WorkspaceError('google', 'This Google API is not switched on for the platform yet')
  if (res.status === 429 || /rateLimitExceeded|userRateLimitExceeded|RATE_LIMIT/i.test(reasons)) return new WorkspaceError('google', 'Google is busy. Try again in a minute.', undefined, 429)
  if (/exportSizeLimitExceeded/i.test(reasons)) return new WorkspaceError('google', 'Too large for Google to export (10 MB limit)', undefined, 413)
  if (/storageQuotaExceeded/i.test(reasons)) return new WorkspaceError('google', 'The Google account is out of storage', undefined, 413)
  if (res.status === 403) return new WorkspaceError('not_found', 'Google does not allow this account to do that', undefined, 403)
  console.error('[google-workspace] request failed', { status: res.status, reason: reasons.slice(0, 120) })
  return new WorkspaceError('google')
}

export async function gfetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await resilientFetch('google:workspace', url, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS),
    }, { timeoutMs: 0 })
  } catch {
    throw new WorkspaceError('google', 'Could not reach Google. Try again.')
  }
  if (!res.ok) throw await failure(res)
  return res
}

export async function gjson<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await gfetch(token, url, init)
  return (await res.json()) as T
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
})
