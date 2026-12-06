import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { appIcons } from '@/lib/shared/app-icons'
import ControllerLoginClient from './ControllerLoginClient'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.console')
  return { title: t('login.metaTitle'), robots: { index: false, follow: false }, icons: appIcons('controller') }
}
export const dynamic = 'force-dynamic'

// Same-site paths only; anything else would make the sign-in page an open redirect. Parsed against a fixed origin so
// tricks like "/\t/evil.com" (the parser drops the tab, leaving "//evil.com") resolve off-site and are refused.
function safeNext(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw
  if (!v || !/^\/(?![/\\])/.test(v)) return '/'
  try {
    const u = new URL(v, 'http://controller.invalid')
    if (u.origin !== 'http://controller.invalid' || u.pathname.startsWith('/login')) return '/'
    return u.pathname + u.search + u.hash
  } catch {
    return '/'
  }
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
