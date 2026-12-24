import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { appIcons } from '@/lib/shared/app-icons'
import { sameSitePath } from '@/lib/shared/same-site-path'
import ControllerLoginClient from './ControllerLoginClient'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.console')
  return { title: t('login.metaTitle'), robots: { index: false, follow: false }, icons: appIcons('controller') }
}
export const dynamic = 'force-dynamic'

// Same-site paths only; anything else would make the sign-in page an open redirect.
function safeNext(raw: string | string[] | undefined): string {
  const path = sameSitePath(Array.isArray(raw) ? raw[0] : raw)
  return path && !path.startsWith('/login') ? path : '/'
}

const INVITE_RE = /^[A-Za-z0-9_-]{20,64}$/
function safeInvite(raw: string | string[] | undefined): string | undefined {
  const v = Array.isArray(raw) ? raw[0] : raw
  return v && INVITE_RE.test(v) ? v : undefined
}

export default async function ControllerLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; invite?: string | string[] }> }) {
  const { next, invite } = await searchParams
  return <ControllerLoginClient next={safeNext(next)} invite={safeInvite(invite)} />
}
