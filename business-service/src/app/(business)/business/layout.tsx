'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useRouter, usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'
import { Sk } from '@/components/admin/kit/skeleton'
import BusinessHeader from '@/components/business/Header'
import { CartProvider } from '@/contexts/CartContext'
import { isBusinessHost } from '@/lib/shared/business-path'

const AUTH_PAGES = ['/business/signin', '/business/signup', '/business/pending']
const AUTH_PAGES_SUBDOMAIN = ['/signin', '/signup', '/pending']
const PUBLIC_LANDING_APEX = '/business'
const PUBLIC_LANDING_SUBDOMAIN = '/'

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, unsure } = useAuth()
  const t = useTranslations('common')
  const router = useRouter()
  const pathname = usePathname()

  const isSubdomain = typeof window !== 'undefined' && isBusinessHost(window.location.hostname)
  const authPages = isSubdomain ? AUTH_PAGES_SUBDOMAIN : AUTH_PAGES
  const signinPath = isSubdomain ? '/signin' : '/business/signin'
  const pendingPath = isSubdomain ? '/pending' : '/business/pending'

  const isAuthPage =
    AUTH_PAGES.some(p => pathname.startsWith(p)) || AUTH_PAGES_SUBDOMAIN.some(p => pathname.startsWith(p))
  const isPublicLanding = pathname === PUBLIC_LANDING_APEX || pathname === PUBLIC_LANDING_SUBDOMAIN
  const isPublic = isAuthPage || isPublicLanding

  useEffect(() => {
    if (isLoading || isPublic) return
    if (!user || !user.isBusiness) {
      router.replace(`${signinPath}?callbackUrl=${encodeURIComponent(pathname)}`)
      return
    }
    if (user.approvalStatus === 'pending') {
      router.replace(pendingPath)
      return
    }
    if (user.approvalStatus === 'rejected') {
      router.replace(`${signinPath}?rejected=1`)
      return
    }
  }, [user, isLoading, isPublic, router, signinPath, pendingPath, pathname])

  if (isPublic) return <>{children}</>

  // Only an approved buyer sees the portal: unsure who it is, a skeleton and nothing of the page.
  if (unsure) {
    return (
      <div className="min-h-screen bg-surface" role="status" aria-busy="true" aria-label={t('status.loading')}>
        <div className="container mx-auto space-y-4 px-4 pt-20 lg:pt-24">
          <Sk className="h-8 w-48" />
          <Sk className="h-40 w-full rounded-lg" />
          <Sk className="h-40 w-full rounded-lg" />
        </div>
      </div>
    )
  }

  if (isLoading || !user?.isBusiness || user.approvalStatus !== 'approved') return null

  return (
    <CartProvider>
      <div className="flex flex-col min-h-screen bg-surface">
        <BusinessHeader />
        <main className="flex-1 pt-16 lg:pt-20">{children}</main>
      </div>
    </CartProvider>
  )
}
