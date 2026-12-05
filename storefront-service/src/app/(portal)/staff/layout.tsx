import type { Metadata, Viewport } from 'next'
import { getTranslations } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('portal.staffApp')
  return {
    title: t('name'),
    description: t('description'),
    robots: 'noindex, nofollow',
    manifest: '/staff/manifest.webmanifest',
    appleWebApp: { capable: true, title: t('name'), statusBarStyle: 'default' },
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#111827',
}

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-surface text-foreground">{children}</div>
}
