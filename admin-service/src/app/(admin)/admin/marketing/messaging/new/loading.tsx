import { ChevronLeft } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

// Step 1 of the composer. SMS and WhatsApp appear only when Site Controls has them on, so only the
// always-on channels are drawn.
const CHANNELS = ['email', 'push']

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    <div className="p-4 sm:p-6" role="status" aria-busy="true" aria-label={t('messaging.new.loadingAria')}>
      <div className="mb-6 space-y-1.5">
        <span className="inline-flex items-center gap-1 text-xs text-foreground-muted">
          <ChevronLeft className="h-3.5 w-3.5" />
          {t('messaging.title')}
        </span>
        <h1 className="text-2xl font-bold text-foreground">{t('messaging.newMessage')}</h1>
        <p className="mt-0.5 text-sm text-foreground-muted">
          {t('messaging.new.stepOf', { step: 1, name: t('messaging.new.stepName.channels') })}
        </p>
      </div>
      <div className="mb-6 flex gap-1">
        {[1, 2, 3].map(s => (
          <span key={s} className={`h-1.5 flex-1 rounded-full ${s === 1 ? 'bg-accent-500' : 'bg-border-default'}`} />
        ))}
      </div>
      <div className="space-y-4">
        <p className="text-sm text-foreground-secondary">
          {t.rich('messaging.new.intro', { link: chunks => chunks })}
        </p>
        {CHANNELS.map(c => (
          <div key={c} className="flex items-start gap-3 rounded-lg border border-border-default bg-surface-elevated p-4">
            <Sk className="mt-1 h-4 w-4 shrink-0 rounded" />
            <div>
              <p className="text-sm font-medium text-foreground">{t(`messaging.channels.${c}`)}</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{t(`messaging.new.channelNote.${c}`)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
