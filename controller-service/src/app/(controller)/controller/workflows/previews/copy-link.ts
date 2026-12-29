import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'

/** Puts a preview's address on the clipboard and says so. */
export function useCopyLink() {
  const t = useTranslations('controller.console')
  const toast = useActionToast()
  return async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t('outreach.clipboard.copied'))
    } catch {
      toast.error(t('outreach.clipboard.failed'))
    }
  }
}
