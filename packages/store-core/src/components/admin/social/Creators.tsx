'use client'

import { useEffect, useState } from 'react'
import { ShieldOff, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useActionToast } from '@/components/admin/kit'
import { Badge, Section, Table, api, btnPrimary, inputCls, when } from '@/components/admin/channels/ui'

interface Creator {
  id: string
  username: string | null
}
interface Perm {
  id: string
  creatorId: string | null
  creator: string | null
  status: string
}
interface Post {
  id: string
  platform: string
  permalink: string | null
  caption: string | null
  creator: string | null
  createdAt: string | null
  adEligibility: string | null
  permissionStatus: string | null
}
interface Section_ {
  connected: boolean
  missingScopes: string[]
  posts: Post[]
  permissions: Perm[]
  postsError?: string
  permissionsError?: string
  extra?: { creators?: Creator[]; creatorsError?: string }
}
interface Overview {
  instagram: Section_
  facebook: Section_
}

const tone = (s: string): 'green' | 'amber' | 'muted' => (s.startsWith('APPROVED') ? 'green' : s.startsWith('PENDING') ? 'amber' : 'muted')

function Gate({ s, name, children }: { s: Section_; name: string; children: React.ReactNode }) {
  const t = useTranslations('admin.marketing')
  if (!s.connected) return <p className="text-sm text-foreground-muted">{t('socialPosts.creators.connect', { name })}</p>
  if (s.missingScopes.length)
    return <p className="text-sm text-foreground-muted">{t('socialPosts.creators.reconnect', { scopes: s.missingScopes.join(', ') })}</p>
  return <>{children}</>
}

function Add({ placeholder, cta, busy, onSubmit }: { placeholder: string; cta: string; busy: boolean; onSubmit: (v: string) => Promise<boolean> }) {
  const [v, setV] = useState('')
  return (
    <form
      className="flex gap-2 flex-wrap mb-3"
      onSubmit={async e => {
        e.preventDefault()
        if (v.trim() && (await onSubmit(v.trim()))) setV('')
      }}
    >
      <input className={`${inputCls} max-w-xs`} value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" className={btnPrimary} disabled={busy || !v.trim()}>
        {cta}
      </button>
    </form>
  )
}

export default function Creators() {
  const t = useTranslations('admin.marketing')
  const timeZone = useStoreConfig().region?.timeZone
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [d, setD] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    api<Overview>('/api/admin/social/creators').then(r => (r.ok ? setD(r.data) : setError(r.data.error || t('socialPosts.creators.loadFailed'))))
  }, [tick, t])

  async function act(body: Record<string, string>): Promise<boolean> {
    setBusy(true)
    const r = await api('/api/admin/social/creators', { method: 'POST', json: body })
    setBusy(false)
    toast.result(r, { success: (r.data as any).message })
    if (r.ok) setTick(n => n + 1)
    return r.ok
  }

  async function revoke(network: 'instagram' | 'facebook', p: Perm) {
    const who = p.creator ? (network === 'instagram' ? `@${p.creator}` : p.creator) : p.creatorId!
    if (!(await confirm({ title: t('socialPosts.creators.revokeTitle'), message: t('socialPosts.creators.revokeMessage', { who }), confirmLabel: t('socialPosts.creators.revoke'), variant: 'danger' }))) return
    await act(network === 'instagram' ? { network, action: 'revoke_ad_permission', creatorId: p.creatorId! } : { network, action: 'revoke_ad_permission', partnerPageId: p.creatorId! })
  }

  async function removeCreator({ id, username }: Creator) {
    if (!(await confirm({ title: t('socialPosts.creators.removeTitle'), message: t('socialPosts.creators.removeMessage', { who: username ? `@${username}` : id }), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    await act({ network: 'instagram', action: 'remove', creatorId: id })
  }

  if (error) return <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
  if (!d) return <p className="text-sm text-foreground-muted">{t('socialPosts.creators.loading')}</p>

  const postCols = [
    { key: 'creator', label: t('socialPosts.creators.creator'), render: (p: Post) => p.creator ?? '-' },
    {
      key: 'post',
      label: t('socialPosts.insights.post'),
      wrap: true,
      render: (p: Post) =>
        p.permalink ? (
          <a href={p.permalink} target="_blank" rel="noreferrer" title={p.caption || undefined} className="line-clamp-2 max-w-[260px] text-accent-500 hover:underline">
            {p.caption ? p.caption.slice(0, 60) : t('socialPosts.post.viewPost')}
          </a>
        ) : (
          (p.caption ?? '-')
        ),
    },
    { key: 'date', label: t('socialPosts.creators.posted'), hideUnder: 'sm' as const, render: (p: Post) => when(p.createdAt, timeZone) },
    {
      key: 'ads',
      label: t('socialPosts.creators.partnershipAds'),
      render: (p: Post) => (p.permissionStatus || p.adEligibility ? <Badge tone={p.adEligibility === 'AD_READY' ? 'green' : 'muted'}>{(p.adEligibility ?? p.permissionStatus ?? '').replace(/_/g, ' ').toLowerCase()}</Badge> : '-'),
    },
  ]
  const permCols = (network: 'instagram' | 'facebook') => [
    { key: 'c', label: t('socialPosts.creators.creator'), render: (p: Perm) => (p.creator ? (network === 'instagram' ? `@${p.creator}` : p.creator) : (p.creatorId ?? '-')) },
    { key: 's', label: t('socialPosts.creators.status'), render: (p: Perm) => <Badge tone={tone(p.status)}>{p.status.replace(/_/g, ' ').toLowerCase()}</Badge> },
    {
      key: 'x',
      label: '',
      render: (p: Perm) =>
        canWrite && p.creatorId && !p.status.startsWith('REVOKED') ? (
          <div className="flex justify-end">
            <IconButton
              icon={ShieldOff}
              size="sm"
              variant="danger"
              label={t('socialPosts.creators.revoke')}
              disabled={busy}
              onClick={() => revoke(network, p)}
            />
          </div>
        ) : null,
    },
  ]
  const ig = d.instagram
  const fb = d.facebook
  const creators = ig.extra?.creators ?? []

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">
        {t('socialPosts.creators.intro')}
      </p>

      <Section title={t('socialPosts.creators.igApproved')}>
        <Gate s={{ ...ig, missingScopes: ig.missingScopes.filter(s => s === 'instagram_branded_content_brand') }} name="Instagram">
          {canWrite && <Add placeholder={t('socialPosts.creators.igUsername')} cta={t('socialPosts.creators.addCreator')} busy={busy} onSubmit={v => act({ network: 'instagram', action: 'approve', username: v })} />}
          {ig.extra?.creatorsError && <p className="text-sm text-red-500 mb-2 [overflow-wrap:anywhere]">{ig.extra.creatorsError}</p>}
          <Table
            rows={creators}
            rowKey={c => c.id}
            empty={t('socialPosts.creators.noApproved')}
            cols={[
              { key: 'u', label: t('socialPosts.creators.creator'), render: c => (c.username ? `@${c.username}` : c.id) },
              {
                key: 'x',
                label: '',
                render: c =>
                  canWrite ? (
                    <div className="flex justify-end">
                      <IconButton icon={Trash2} size="sm" variant="danger" label={tc('actions.remove')} disabled={busy} onClick={() => removeCreator(c)} />
                    </div>
                  ) : null,
              },
            ]}
          />
        </Gate>
      </Section>

      <Section title={t('socialPosts.creators.igPosts')}>
        <Gate s={{ ...ig, missingScopes: ig.missingScopes.filter(s => s === 'instagram_branded_content_ads_brand') }} name="Instagram">
          {ig.postsError && <p className="text-sm text-red-500 mb-2 [overflow-wrap:anywhere]">{ig.postsError}</p>}
          <Table rows={ig.posts} rowKey={p => p.id} cols={postCols} empty={t('socialPosts.creators.noIgPosts')} />
        </Gate>
      </Section>

      <Section title={t('socialPosts.creators.igPermissions')}>
        <Gate s={{ ...ig, missingScopes: ig.missingScopes.filter(s => s === 'instagram_branded_content_ads_brand') }} name="Instagram">
          {canWrite && <Add placeholder={t('socialPosts.creators.creatorIgUsername')} cta={t('socialPosts.creators.requestPermission')} busy={busy} onSubmit={v => act({ network: 'instagram', action: 'request_ad_permission', username: v })} />}
          {ig.permissionsError && <p className="text-sm text-red-500 mb-2 [overflow-wrap:anywhere]">{ig.permissionsError}</p>}
          <Table rows={ig.permissions} rowKey={p => p.id} cols={permCols('instagram')} empty={t('socialPosts.creators.noIgPermissions')} />
        </Gate>
      </Section>

      <Section title={t('socialPosts.creators.fbPosts')}>
        <Gate s={fb} name="Facebook">
          {fb.postsError && <p className="text-sm text-red-500 mb-2 [overflow-wrap:anywhere]">{fb.postsError}</p>}
          <Table rows={fb.posts} rowKey={p => p.id} cols={postCols} empty={t('socialPosts.creators.noFbPosts')} />
        </Gate>
      </Section>

      <Section title={t('socialPosts.creators.fbPermissions')}>
        <Gate s={fb} name="Facebook">
          {canWrite && <Add placeholder={t('socialPosts.creators.creatorFbPageId')} cta={t('socialPosts.creators.requestPermission')} busy={busy} onSubmit={v => act({ network: 'facebook', action: 'request_ad_permission', partnerPageId: v })} />}
          {fb.permissionsError && <p className="text-sm text-red-500 mb-2 [overflow-wrap:anywhere]">{fb.permissionsError}</p>}
          <Table rows={fb.permissions} rowKey={p => p.id} cols={permCols('facebook')} empty={t('socialPosts.creators.noFbPermissions')} />
        </Gate>
      </Section>
    </div>
  )
}
