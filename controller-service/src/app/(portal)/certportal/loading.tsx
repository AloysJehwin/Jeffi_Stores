import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import PortalBrandPanel from '@/components/portal/PortalBrandPanel'
import { certPortal } from './portal-text'

export default function Loading() {
  const t = useTranslations('controller.console')
  const { brand, signIn } = certPortal(t)
  return (
    <div className="min-h-screen flex flex-col bg-surface text-foreground" aria-busy="true" aria-label={t('certportal.loading')}>
      <div className="flex-1 grid lg:grid-cols-2">
        <div className="hidden lg:grid">
          <PortalBrandPanel badge={brand.badge} heading={brand.heading} points={brand.points} footnote={brand.footnote} />
        </div>
        <main className="flex flex-col justify-center px-4 lg:px-8 xl:px-16 py-12">
          <div className="w-full mx-auto max-w-sm lg:text-center">
            <h1 className="text-2xl font-bold text-foreground">{signIn.heading}</h1>
            <p className="mt-2 text-sm text-foreground-secondary">{signIn.description}</p>
            <div className="mt-8 space-y-4">
              <Sk className="h-11 max-md:h-control w-full rounded-xl" />
              <Sk className="h-11 max-md:h-control w-full rounded-xl" />
              <Sk className="h-11 max-md:h-control w-full rounded-xl" />
            </div>
            {signIn.footnote && <p className="mt-6 text-xs text-foreground-muted">{signIn.footnote}</p>}
          </div>
        </main>
      </div>
    </div>
  )
}
