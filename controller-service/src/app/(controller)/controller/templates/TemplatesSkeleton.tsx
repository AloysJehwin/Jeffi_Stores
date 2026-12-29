import { useTranslations } from 'next-intl'
import { LoadingTabs, Sk } from '@/components/admin/kit/skeleton'
import { EMBEDDED_PAGE_SIZE } from '@/components/admin/kit/page-size'

export default function TemplatesSkeleton() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 max-md:space-y-4">
    <LoadingTabs tabs={[t('messageTemplates.channel.email'), t('messageTemplates.channel.sms'), t('messageTemplates.channel.whatsapp')]} />
    <div className="grid grid-cols-1 items-start gap-5 max-md:gap-4 lg:grid-cols-[320px_1fr]">
      <div className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <div className="space-y-2 border-b border-border-default p-3">
          <Sk className="h-control rounded-lg" />
          <Sk className="h-control rounded-lg" />
        </div>
        {Array.from({ length: EMBEDDED_PAGE_SIZE }).map((_, i) => (
          <div key={i} className="space-y-2 border-b border-border-default px-4 py-3 last:border-0">
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-3 w-1/3" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <Sk className="h-4 w-1/3" />
      </div>
    </div>
    </div>
  )
}
