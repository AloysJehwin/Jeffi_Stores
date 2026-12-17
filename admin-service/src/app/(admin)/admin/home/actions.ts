'use server'

import { getTranslations } from 'next-intl/server'
import { homeAuth } from '@/lib/admin/home/auth'
import { loadHomeSnapshot, type HomeSnapshot, type Say } from '@/lib/admin/home/snapshot'

// Home's numbers again, after the admin approved an agent change. Read for the caller only, each card by its own scope.
export async function refreshHome(): Promise<HomeSnapshot | null> {
  const auth = await homeAuth()
  if (!auth) return null
  const t = await getTranslations('admin.core')
  return loadHomeSnapshot(auth, ((key, values) => t(key as never, values as never)) as Say)
}
