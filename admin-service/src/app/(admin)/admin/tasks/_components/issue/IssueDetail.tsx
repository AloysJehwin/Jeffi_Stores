'use client'

import { useTranslations } from 'next-intl'
import { ErrorState, Sk } from '@/components/admin/kit'
import ActivityTabs from './ActivityTabs'
import AttachmentsSection from './AttachmentsSection'
import IssueFields from './IssueFields'
import IssueHeader from './IssueHeader'
import { InlineText, InlineTextArea } from './InlineEdit'
import LinksSection from './LinksSection'
import RecordsSection from './RecordsSection'
import SubtasksSection from './SubtasksSection'
import { useIssue } from './use-issue'

// One issue, in the side panel or on its own page. Two columns when there is room
// (main left, details right); on a narrow panel the details come first.

export interface IssueDetailProps {
  issueRef: string
  variant: 'panel' | 'page'
  /** Panel: the X in the header. */
  onClose?: () => void
  /** After a delete: the panel closes, the page goes back to the list. */
  onDeleted?: () => void
  /** Panel: open a linked issue in place (sub-task, link, parent). */
  onOpenIssue?: (key: string) => void
}

export default function IssueDetail({ issueRef, variant, onClose, onDeleted, onOpenIssue }: IssueDetailProps) {
  const t = useTranslations('admin.tasks')
  const { ctl, error, retry } = useIssue(issueRef, onOpenIssue)
  // The page sits on the admin's white card; the panel is its own surface.
  const pad = variant === 'panel' ? 'p-4 sm:p-6' : 'rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-6'

  if (error) {
    return (
      <div className={pad}>
        {onClose && (
          <div className="mb-2 flex justify-end">
            <button type="button" onClick={onClose} className="text-sm text-foreground-muted hover:text-foreground">
              {t('issue.close')}
            </button>
          </div>
        )}
        <ErrorState
          body={error}
          actionNode={
            <button type="button" onClick={retry} className="control-sm border border-border-default text-foreground hover:bg-surface-secondary">
              {t('issue.retry')}
            </button>
          }
        />
      </div>
    )
  }
  if (!ctl) {
    return (
      <div className={`space-y-4 ${pad}`} aria-busy="true" aria-label={t('issue.loading')}>
        <Sk className="h-4 w-32" />
        <Sk className="h-7 w-3/4" />
        <div className="grid gap-6 max-md:gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="space-y-3">
            <Sk className="h-24 w-full" />
            <Sk className="h-16 w-full" />
          </div>
          <div className="space-y-3">
            <Sk className="h-8 w-full" />
            <Sk className="h-8 w-full" />
            <Sk className="h-8 w-full" />
          </div>
        </div>
      </div>
    )
  }

  const { issue, canWrite, patch } = ctl
  return (
    <div className={`[container-type:inline-size] ${pad}`}>
      <IssueHeader ctl={ctl} variant={variant} onClose={onClose} onDeleted={onDeleted} />
      <InlineText
        label={t('issue.field.title')}
        canEdit={canWrite}
        value={issue.title}
        maxLength={255}
        validate={v => (v ? null : t('issue.titleRequired'))}
        onSave={title => patch({ title }, { title })}
        display={<h2 className="break-words text-xl font-semibold text-foreground">{issue.title}</h2>}
        className="mt-2"
        inputClassName="text-lg font-semibold"
      />
      <div className={`mt-5 grid gap-6 max-md:gap-4 [@container_(min-width:52rem)]:grid-cols-[minmax(0,1fr)_18rem] [@container_(min-width:52rem)]:gap-8`}>
        <aside aria-label={t('issue.details')} className={`min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 [@container_(min-width:52rem)]:order-2 [@container_(min-width:52rem)]:self-start`}>
          <IssueFields ctl={ctl} />
        </aside>
        <div className={`min-w-0 space-y-7 [@container_(min-width:52rem)]:order-1`}>
          <section aria-label={t('issue.field.description')}>
            <h3 className="mb-2 text-sm font-semibold text-foreground">{t('issue.field.description')}</h3>
            <InlineTextArea label={t('issue.field.description')} canEdit={canWrite} value={issue.description ?? ''} placeholder={t('issue.descriptionPlaceholder')} onSave={v => patch({ description: v || null }, { description: v || null })} />
          </section>
          <SubtasksSection ctl={ctl} />
          <LinksSection ctl={ctl} />
          <RecordsSection ctl={ctl} />
          <AttachmentsSection ctl={ctl} />
          <ActivityTabs ctl={ctl} />
        </div>
      </div>
    </div>
  )
}
