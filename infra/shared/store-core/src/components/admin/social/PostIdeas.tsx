'use client'

import { useState } from 'react'
import { Lightbulb } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanUseAi } from '@/contexts/AdminScopesContext'
import { api, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'

export interface PostIdea {
  caption: string
  hashtags: string[]
}

// "Ideas": a few AI post ideas about the subject (a product or an ecom service) and an optional brief, shown inline
// under the caption; picking one fills the caption and hashtags.
export default function PostIdeas({ subject, onUse }: { subject: string; onUse: (idea: PostIdea) => void }) {
  const t = useTranslations('admin.marketing')
  const canAi = useCanUseAi('social:write')
  const [open, setOpen] = useState(false)
  const [brief, setBrief] = useState('')
  const [ideas, setIdeas] = useState<PostIdea[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!canAi) return null

  async function generate() {
    setBusy(true)
    setError(null)
    const r = await api<{ ideas: PostIdea[] }>('/api/admin/social/ideas', { method: 'POST', json: { subject, brief, count: 3 } })
    setBusy(false)
    if (!r.ok) return setError(r.data.error || t('socialPosts.ideas.failed'))
    setIdeas(r.data.ideas ?? [])
  }

  return (
    <div>
      <button type="button" className="text-xs text-accent-500 hover:underline inline-flex items-center gap-1" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <Lightbulb className="w-3 h-3" /> {t('socialPosts.ideas.open')}
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-border-default bg-surface-secondary p-2.5">
          <div className="flex flex-wrap gap-2">
            <input
              className={`${inputCls} min-w-[12rem] flex-1`}
              value={brief}
              onChange={e => setBrief(e.target.value)}
              placeholder={t('socialPosts.ideas.briefPlaceholder')}
              aria-label={t('socialPosts.ideas.brief')}
            />
            {/* Quiet once there are ideas: using one is the next step. */}
            <button type="button" className={ideas?.length ? btnGhost : btnPrimary} disabled={busy || (!subject.trim() && !brief.trim())} onClick={generate}>
              {busy ? t('socialPosts.ideas.thinking') : ideas ? t('socialPosts.ideas.again') : t('socialPosts.ideas.generate')}
            </button>
          </div>
          {!subject.trim() && !brief.trim() && <p className="text-xs text-foreground-muted">{t('socialPosts.ideas.needSubject')}</p>}
          {error && <p className="text-xs text-red-500">{error}</p>}
          {ideas?.length === 0 && <p className="text-xs text-foreground-muted">{t('socialPosts.ideas.none')}</p>}
          {ideas?.map((idea, i) => (
            <div key={i} className="flex items-start gap-2 rounded-md border border-border-default bg-surface p-2">
              <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                <p>{idea.caption}</p>
                {idea.hashtags.length > 0 && <p className="mt-1 text-xs text-foreground-muted">{idea.hashtags.join(' ')}</p>}
              </div>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => {
                  onUse(idea)
                  setOpen(false)
                }}
              >
                {t('socialPosts.ideas.use')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
