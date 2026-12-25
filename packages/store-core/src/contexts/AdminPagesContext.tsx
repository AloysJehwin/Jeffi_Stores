'use client'

import { createContext, useContext } from 'react'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

// The admin pages this person can open, by their shown names: what the global search offers (AdminShell).
export const AdminPagesContext = createContext<AdminSearchEntry[]>([])

export const useAdminPages = () => useContext(AdminPagesContext)
