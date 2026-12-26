'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { TabAction } from '@/components/admin/kit/core'

/** Opens the create dialog on the current tab: ?create=1, read by the issue panel host. The page's main action, so it
 * takes the header's primary slot (icon only beside "…" on phones). */
export default function NewTaskAction() {
  const t = useTranslations('admin.tasks')
  const canWrite = useHasScope('tasks:write')
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  if (!canWrite) return null
  const open = () => {
    const p = new URLSearchParams(sp.toString())
    p.delete('issue')
    p.set('create', '1')
    router.replace(`${pathname}?${p}`, { scroll: false })
  }
  return <TabAction onClick={open} icon={<Plus className="h-4 w-4" aria-hidden />} label={t('create.action')} />
}
