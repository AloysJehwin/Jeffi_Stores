'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ListPlus } from 'lucide-react'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useShareConfig } from '@/components/admin/share/ShareProvider'
import { TASK_RECORD_KINDS } from '@/lib/tasks/types'
import { CreateIssueDialog, type CreateIssuePrefill, type CreateRecord } from './CreateIssueDialog'

interface Props {
  /** The record this page shows; the task links to it. */
  record?: CreateRecord
  /** The record's name on the page (order number, product name). */
  title?: string
  className?: string
}

const btn = 'control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground'

export const canLinkTask = (kind: string) => kind === 'customer' || (TASK_RECORD_KINDS as readonly string[]).includes(kind)

/** Header icon that opens the create form linked to the page's record. Store admin only, with tasks:write. */
export default function CreateTaskButton(props: Props) {
  const cfg = useShareConfig()
  return cfg?.tasks ? <Gate {...props} /> : null
}

function Gate(props: Props) {
  return useHasScope('tasks:write') ? <Button {...props} /> : null
}

function Button({ record, title, className = '' }: Props) {
  const t = useTranslations('admin.tasks')
  const [open, setOpen] = useState(false)
  const [prefill, setPrefill] = useState<CreateIssuePrefill>()
  const linked = record && canLinkTask(record.kind) ? record : undefined

  const start = () => {
    const name = title?.trim()
    const kind = linked ? t(`create.kind.${linked.kind}`) : ''
    setPrefill({
      title: linked && name ? t('create.recordLabel', { kind, name }) : name ?? '',
      description: t('create.prefillDescription', { url: window.location.href }),
      record: linked ? { ...linked, label: name } : undefined,
    })
    setOpen(true)
  }

  return (
    <>
      <button type="button" onClick={start} title={t('create.action')} aria-label={t('create.action')} aria-haspopup="dialog" className={`${btn} ${className}`}>
        <ListPlus className="h-4 w-4" aria-hidden />
      </button>
      <CreateIssueDialog open={open} onClose={() => setOpen(false)} prefill={prefill} />
    </>
  )
}
