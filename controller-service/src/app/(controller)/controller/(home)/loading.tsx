import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

// Home has no page header: a greeting, the day's line, a few pills and the ask box, centred.
export default function Loading() {
  const t = useTranslations('admin.kit')
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-4 md:p-6" role="status" aria-busy="true" aria-label={t('states.loading')}>
      <Sk className="h-8 w-72 max-w-full" />
      <Sk className="h-4 w-96 max-w-full" />
      <div className="flex flex-wrap justify-center gap-2">
        <Sk className="h-7 w-32 rounded-full" />
        <Sk className="h-7 w-28 rounded-full" />
        <Sk className="h-7 w-36 rounded-full" />
      </div>
      <Sk className="mt-4 h-12 w-full max-w-2xl rounded-2xl" />
    </div>
  )
}
