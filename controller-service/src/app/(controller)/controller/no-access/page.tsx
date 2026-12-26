import Link from 'next/link'
import { ShieldOff } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageBody } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'

export const dynamic = 'force-dynamic'

export default function NoAccessPage() {
  const t = useTranslations('controller.console')
  return (
    <PageBody>
      <EmptyState
        icon={<ShieldOff className="h-5 w-5" />}
        title={t('noAccess.title')}
        body={t('noAccess.body')}
        actionNode={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link href="/" className="control-md max-md:h-control bg-accent-500 font-medium text-white hover:bg-accent-600">{t('noAccess.overview')}</Link>
            <Link href="/settings" className="control-md max-md:h-control border border-border-default bg-surface font-medium text-foreground hover:bg-surface-secondary">{t('nav.settings')}</Link>
          </div>
        }
      />
    </PageBody>
  )
}
