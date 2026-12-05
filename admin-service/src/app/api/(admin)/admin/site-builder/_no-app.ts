import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { storeHasApp } from '@/lib/site/app-surface'

/** 403 when a request names the app surface on a store with no mobile app; null otherwise (the check runs only for 'app'). */
export async function noAppDenial(...surfaces: unknown[]): Promise<NextResponse | null> {
  if (!surfaces.includes('app') || (await storeHasApp())) return null
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.noApp') }, { status: 403 })
}
