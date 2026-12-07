'use client'

import { Dialog } from '@/components/admin/kit'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'

interface NoteEntry {
  userId: string
  customerName: string
  adminName: string
  body: string
  createdAt: string
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function timeAgo(iso: string, t: T) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (diff < 60) return t('crm.ago.seconds', { n: String(diff) })
  if (diff < 3600) return t('crm.ago.minutes', { n: String(Math.floor(diff / 60)) })
  if (diff < 86400) return t('crm.ago.hours', { n: String(Math.floor(diff / 3600)) })
  return t('crm.ago.days', { n: String(Math.floor(diff / 86400)) })
}

function NoteRow({ n }: { n: NoteEntry }) {
  const t = useTranslations('admin.customers')
  return (
    <div className="border-l-2 border-accent-500 pl-3 py-1">
      <p className="text-sm text-foreground whitespace-pre-wrap break-words line-clamp-3" title={n.body}>{n.body}</p>
      <p className="text-[10px] text-foreground-muted mt-1 [overflow-wrap:anywhere]">
        <Link href={ap(`/admin/customers/${n.userId}/view`)} className="text-accent-500 hover:underline">
          {n.customerName}
        </Link>
        {' · '}
        {n.adminName}
        {' · '}
        {timeAgo(n.createdAt, t)}
      </p>
    </div>
  )
}

export default function RecentNotesCard({ items }: { items: NoteEntry[] }) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(false)
  const preview = items.slice(0, 3)
  const hasMore = items.length > 3

  return (
    <>
      <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 lg:col-span-2">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.notes.title')}</h2>
          {hasMore && (
            <button onClick={() => setOpen(true)} className="text-xs text-accent-500 hover:text-accent-600 font-medium">
              {t('crm.common.viewAllCount', { n: items.length })}
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-foreground-muted">
            {t('crm.notes.empty')}
          </p>
        ) : (
          <div className="space-y-3">
            {preview.map((n, i) => (
              <NoteRow key={i} n={n} />
            ))}
            {hasMore && (
              <button
                onClick={() => setOpen(true)}
                className="w-full text-center text-xs text-foreground-muted hover:text-foreground pt-1 pb-0.5 transition-colors"
              >
                {t('crm.common.more', { n: items.length - 3 })}
              </button>
            )}
          </div>
        )}
      </div>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('crm.notes.title')}
        description={t('crm.notes.description', { n: items.length })}
        size="md"
        zIndex="z-[300]"
      >
        <div className="space-y-3">
          {items.map((n, i) => (
            <NoteRow key={i} n={n} />
          ))}
        </div>
      </Dialog>
    </>
  )
}
