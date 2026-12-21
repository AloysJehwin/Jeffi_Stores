'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useHasScope } from '@/contexts/AdminScopesContext'

/** Opens the create dialog on the current tab: ?create=1, read by the issue panel host. */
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
  return (
    <button type="button" onClick={open} className="control-md inline-flex items-center gap-1.5 bg-accent-500 font-medium text-white hover:bg-accent-600">
      <Plus className="h-4 w-4" aria-hidden />
      {t('create.action')}
    </button>
  )
}
