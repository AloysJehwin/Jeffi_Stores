import type { ReactNode } from 'react'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

export function asAdmin(ui: ReactNode, scopes: string[] = []) {
  return <AdminScopesProvider role="administrator" scopes={scopes}>{ui}</AdminScopesProvider>
}
// A Manager: held to its scopes, up to the Manager ceiling.
export function asMember(ui: ReactNode, scopes: string[] = []) {
  return <AdminScopesProvider role="admin" scopes={scopes}>{ui}</AdminScopesProvider>
}
