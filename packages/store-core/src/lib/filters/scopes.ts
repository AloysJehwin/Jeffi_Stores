import { hasScope } from '@/lib/auth/scopes'

// What reading a registered list takes: its scope, or several at once (a sales channel's products need the channel's and
// the products').

interface Scoped {
  scope: string
  exportScope?: string
  alsoScopes?: string[]
}

export function readScopes(list: Scoped, exporting = false): string | string[] {
  const own = (exporting && list.exportScope) || list.scope
  return list.alsoScopes?.length ? [own, ...list.alsoScopes] : own
}

export const mayRead = (admin: { role: string; scopes: string[] }, list: Scoped) =>
  [readScopes(list)].flat().every(s => hasScope(admin.role, admin.scopes, s))
