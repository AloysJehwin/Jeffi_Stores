'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { Empty, Section, api, btnGhost, btnPrimary } from '@/components/admin/channels/ui'
import PostGroup from './PostGroup'
import { CardsLoading } from './loading-parts'
import { groupPosts, type Post } from './shared'

export default function Approvals({ posts, canApprove: canApproveProp, onChange }: { posts: Post[] | null; canApprove: boolean; onChange: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const hasApprove = useHasScope('social:approve')
  const canApprove = canApproveProp && hasApprove
  const { showToast } = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const waiting = groupPosts((posts ?? []).filter(p => p.approval_status === 'pending' && p.status !== 'cancelled'))

  async function decide(id: string, approve: boolean) {
    setBusy(`${approve}:${id}`)
    const r = await api(`/api/admin/social-posts/${id}/approve`, { method: 'POST', json: { approve } })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || tc('status.failed'), 'error')
    else showToast(approve ? t('socialPosts.approvals.approved') : t('socialPosts.approvals.rejected'), 'success')
    onChange()
  }

  return (
    <Section title={waiting.length ? t('socialPosts.approvals.titleCount', { count: waiting.length }) : t('socialPosts.approvals.title')}>
      {!posts ? (
        <CardsLoading />
      ) : !waiting.length ? (
        <Empty msg={t('socialPosts.approvals.empty')} />
      ) : (
        <div className="space-y-3">
          {!canApprove && <p className="text-xs text-foreground-muted">{canWrite ? t('socialPosts.approvals.noteCanEdit') : t('socialPosts.approvals.note')}</p>}
          {waiting.map(g => (
            <div key={g[0].group_id ?? g[0].id} className="space-y-2">
              <PostGroup posts={g} onChange={onChange} />
              {canApprove && (
                <div className="flex gap-2 justify-end">
                  <button type="button" className={btnGhost} disabled={!!busy} onClick={() => decide(g[0].id, false)}>
                    {busy === `false:${g[0].id}` ? t('socialPosts.approvals.rejecting') : t('socialPosts.approvals.reject')}
                  </button>
                  <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => decide(g[0].id, true)}>
                    {busy === `true:${g[0].id}` ? t('socialPosts.approvals.approving') : g.length > 1 ? t('socialPosts.approvals.approveAll', { count: g.length }) : t('socialPosts.approvals.approve')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}
