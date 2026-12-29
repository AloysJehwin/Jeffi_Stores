'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Badge, Empty, Section, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { PLATFORMS, PLATFORM_LABEL, type Platform, type Template } from './shared'
import { useSocialSurface } from './surface-context'
import { useLiveRefresh } from '@/lib/client/live-refresh'

const lbl = 'block text-xs font-medium text-foreground-secondary mb-1'

export default function Library() {
  // Auto-post rules react to product changes: a store's only.
  const store = useSocialSurface().kind === 'store'
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const loadTemplates = useCallback(async () => {
    const r = await api<{ templates: Template[] }>('/api/admin/social/templates')
    setTemplates(r.ok ? (r.data.templates ?? []) : [])
  }, [])
  useEffect(() => {
    loadTemplates()
  }, [loadTemplates])

  return (
    <div className="space-y-4">
      <Templates templates={templates} reload={loadTemplates} />
      {store && <Rules templates={templates ?? []} />}
    </div>
  )
}

function Templates({ templates, reload }: { templates: Template[] | null; reload: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [editing, setEditing] = useState<Template | 'new' | null>(null)
  const confirm = useConfirm()
  const [busy, setBusy] = useState<string | null>(null)
  const { shown, pager } = usePagedRows(templates ?? [])

  async function remove({ id, name }: Template) {
    if (!(await confirm({ title: t('socialPosts.library.templates.deleteTitle'), message: t('socialPosts.library.templates.deleteMessage', { name }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    setBusy(id)
    const r = await api(`/api/admin/social/templates/${id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || t('socialPosts.library.deleteFailed'), 'error')
    reload()
  }

  return (
    <Section title={t('socialPosts.library.templates.title')} action={canWrite ? <IconButton icon={Plus} label={t('socialPosts.library.templates.new')} onClick={() => setEditing('new')} /> : undefined}>
      <p className="text-xs text-foreground-muted mb-3">
        {t.rich('socialPosts.library.templates.placeholders', {
          tokens: '{name} {price} {old_price} {url}',
          code: chunks => <span className="font-mono">{chunks}</span>,
        })}
      </p>
      {editing && (
        <TemplateForm
          initial={editing === 'new' ? null : editing}
          onDone={saved => {
            setEditing(null)
            if (saved) reload()
          }}
        />
      )}
      {!templates ? (
        <LoadingLines lines={4} />
      ) : !templates.length ? (
        <Empty msg={t('socialPosts.library.templates.empty')} />
      ) : (
        <>
          <ul className="divide-y divide-border-default">
            {shown.map(tpl => (
              <li key={tpl.id} className="py-2 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{tpl.name}</p>
                  <p className="text-xs text-foreground-muted line-clamp-2 whitespace-pre-line break-words" title={tpl.caption}>{tpl.caption}</p>
                  {tpl.hashtags && <p className="text-xs text-blue-600 dark:text-blue-400 truncate" title={tpl.hashtags}>{tpl.hashtags}</p>}
                </div>
                {canWrite && (
                  <div className="flex gap-0.5">
                    <IconButton icon={Pencil} size="sm" label={tc('actions.edit')} onClick={() => setEditing(tpl)} />
                    <IconButton icon={Trash2} size="sm" variant="danger" label={tc('actions.delete')} busy={busy === tpl.id} onClick={() => remove(tpl)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Pager control={pager} noun={t('socialPosts.library.templates.noun')} />
        </>
      )}
    </Section>
  )
}

function TemplateForm({ initial, onDone }: { initial: Template | null; onDone: (saved: boolean) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [name, setName] = useState(initial?.name ?? '')
  const [caption, setCaption] = useState(initial?.caption ?? '')
  const [hashtags, setHashtags] = useState(initial?.hashtags ?? '')
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    const json = { name: name.trim(), caption: caption.trim(), hashtags: hashtags.trim() || null }
    const r = initial
      ? await api(`/api/admin/social/templates/${initial.id}`, { method: 'PATCH', json })
      : await api('/api/admin/social/templates', { method: 'POST', json })
    setSaving(false)
    if (!r.ok) return showToast(r.data.error || t('socialPosts.post.saveFailed'), 'error')
    onDone(true)
  }

  if (!canWrite) return null
  return (
    <div className="mb-4 rounded-lg bg-surface-secondary p-3 space-y-2">
      <div>
        <label className={lbl}>{t('socialPosts.library.templates.name')}</label>
        <input className={inputCls} value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div>
        <label className={lbl}>{t('socialPosts.post.caption')}</label>
        <AIEnrichButton
          fieldLabel="Social caption template"
          value={caption}
          onChange={setCaption}
          scope="social:write"
          variables={['name', 'price', 'old_price', 'url']}
          multiline
          write
          broadcast
          context={`Reusable social post caption "${name}"; {name} {price} {old_price} {url} are filled from the product.`}
        >
          <textarea rows={4} className={`${inputCls} pe-8`} value={caption} onChange={e => setCaption(e.target.value)} placeholder={t('socialPosts.library.templates.captionPlaceholder', { nameToken: '{name}', priceToken: '{price}', urlToken: '{url}' })} />
        </AIEnrichButton>
      </div>
      <div>
        <label className={lbl}>{t('socialPosts.post.hashtags')}</label>
        <input className={inputCls} value={hashtags} onChange={e => setHashtags(e.target.value)} />
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" className={btnGhost} onClick={() => onDone(false)}>
          {tc('actions.cancel')}
        </button>
        <button type="button" className={btnPrimary} disabled={saving || !name.trim() || !caption.trim()} onClick={save}>
          {saving ? tc('status.saving') : tc('actions.save')}
        </button>
      </div>
    </div>
  )
}

interface Rule {
  id: string
  trigger: 'new_product' | 'back_in_stock' | 'price_drop'
  platforms: Platform[]
  template_id: string | null
  min_drop_pct: number
  require_approval: boolean
  enabled: boolean
}

const TRIGGERS: Rule['trigger'][] = ['new_product', 'back_in_stock', 'price_drop']
const RULE_PLATFORMS = PLATFORMS.filter(p => p !== 'ig_reel' && p !== 'youtube')

function Rules({ templates }: { templates: Template[] }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [editing, setEditing] = useState<Rule | 'new' | null>(null)
  const confirm = useConfirm()
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async (quiet = false) => {
    const r = await api<{ rules: Rule[] }>('/api/admin/social/autopost')
    if (r.ok) setRules(r.data.rules ?? [])
    else if (!quiet) setRules([])
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}), editing === null)

  async function remove({ id, trigger }: Rule) {
    // i18n-keys: admin.marketing.socialPosts.library.rules.trigger.*
    const name = t(`socialPosts.library.rules.trigger.${trigger}`)
    if (!(await confirm({ title: t('socialPosts.library.rules.deleteTitle'), message: t('socialPosts.library.rules.deleteMessage', { trigger: name }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    setBusy(id)
    const r = await api(`/api/admin/social/autopost/${id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || t('socialPosts.library.deleteFailed'), 'error')
    load()
  }

  async function toggle(rule: Rule) {
    setBusy(rule.id)
    const r = await api(`/api/admin/social/autopost/${rule.id}`, { method: 'PATCH', json: toBody({ ...rule, enabled: !rule.enabled }) })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || t('socialPosts.post.saveFailed'), 'error')
    load()
  }

  return (
    <Section title={t('socialPosts.library.rules.title')} action={canWrite ? <IconButton icon={Plus} label={t('socialPosts.library.rules.new')} onClick={() => setEditing('new')} /> : undefined}>
      <p className="text-xs text-foreground-muted mb-3">
        {t('socialPosts.library.rules.intro')}
      </p>
      {editing && (
        <RuleForm
          initial={editing === 'new' ? null : editing}
          templates={templates}
          onDone={saved => {
            setEditing(null)
            if (saved) load()
          }}
        />
      )}
      {!rules ? (
        <LoadingLines lines={3} />
      ) : !rules.length ? (
        <Empty msg={t('socialPosts.library.rules.empty')} />
      ) : (
        <ul className="divide-y divide-border-default">
          {rules.map(r => (
            <li key={r.id} className="py-2 flex items-center gap-3 flex-wrap">
              {/* i18n-keys: admin.marketing.socialPosts.library.rules.trigger.* */}
              <span className="text-sm font-medium w-32">{t(`socialPosts.library.rules.trigger.${r.trigger}`)}</span>
              <span className="text-sm text-foreground-secondary flex-1 min-w-[10rem] break-words">
                {r.platforms.map(p => PLATFORM_LABEL[p] ?? p).join(', ')}
                {r.trigger === 'price_drop' ? `, ${t('socialPosts.library.rules.atLeastOff', { percent: r.min_drop_pct })}` : ''}
                {r.template_id ? `, ${t('socialPosts.library.rules.usesTemplate', { name: templates.find(x => x.id === r.template_id)?.name ?? '' })}` : ''}
              </span>
              {r.require_approval && <Badge tone="amber">{t('socialPosts.library.rules.needsApproval')}</Badge>}
              {canWrite ? <Toggle size="sm" checked={r.enabled} disabled={busy === r.id} onChange={() => toggle(r)} label={r.enabled ? t('socialPosts.library.rules.on') : t('socialPosts.library.rules.off')} /> : <Badge tone={r.enabled ? 'green' : 'muted'}>{r.enabled ? t('socialPosts.library.rules.onBadge') : t('socialPosts.library.rules.offBadge')}</Badge>}
              {canWrite && (
                <div className="flex gap-0.5">
                  <IconButton icon={Pencil} size="sm" label={tc('actions.edit')} onClick={() => setEditing(r)} />
                  <IconButton icon={Trash2} size="sm" variant="danger" label={tc('actions.delete')} busy={busy === r.id} onClick={() => remove(r)} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

const toBody = (r: Omit<Rule, 'id'>) => ({
  trigger: r.trigger,
  platforms: r.platforms,
  templateId: r.template_id || null,
  minDropPct: Number(r.min_drop_pct),
  requireApproval: r.require_approval,
  enabled: r.enabled,
})

function RuleForm({ initial, templates, onDone }: { initial: Rule | null; templates: Template[]; onDone: (saved: boolean) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [r, setR] = useState<Omit<Rule, 'id'>>(
    initial ?? { trigger: 'new_product', platforms: ['fb'], template_id: null, min_drop_pct: 10, require_approval: true, enabled: true }
  )
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<Rule>) => setR(x => ({ ...x, ...patch }))

  async function save() {
    setSaving(true)
    const res = initial
      ? await api(`/api/admin/social/autopost/${initial.id}`, { method: 'PATCH', json: toBody(r) })
      : await api('/api/admin/social/autopost', { method: 'POST', json: toBody(r) })
    setSaving(false)
    if (!res.ok) return showToast(res.data.error || t('socialPosts.post.saveFailed'), 'error')
    onDone(true)
  }

  if (!canWrite) return null
  return (
    <div className="mb-4 rounded-lg bg-surface-secondary p-3 space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={lbl}>{t('socialPosts.library.rules.when')}</label>
          <AdminSelect md
            className="w-full"
            ariaLabel={t('socialPosts.library.rules.when')}
            value={r.trigger}
            onChange={v => set({ trigger: v as Rule['trigger'] })}
            // i18n-keys: admin.marketing.socialPosts.library.rules.trigger.*
            options={TRIGGERS.map(k => ({ value: k, label: t(`socialPosts.library.rules.trigger.${k}`) }))}
          />
        </div>
        <div>
          <label className={lbl}>{t('socialPosts.library.rules.template')}</label>
          <AdminSelect md
            className="w-full"
            ariaLabel={t('socialPosts.library.rules.template')}
            value={String(r.template_id ?? '')}
            onChange={v => set({ template_id: v || null })}
            options={[{ value: '', label: t('socialPosts.library.rules.generatedCaption') }, ...templates.map(x => ({ value: String(x.id), label: x.name }))]}
          />
        </div>
        {r.trigger === 'price_drop' && (
          <div>
            <label className={lbl}>{t('socialPosts.library.rules.minDrop')}</label>
            <input type="number" min={1} max={90} className={inputCls} value={r.min_drop_pct} onChange={e => set({ min_drop_pct: Number(e.target.value) })} />
          </div>
        )}
      </div>
      <div>
        <label className={lbl}>{t('socialPosts.library.rules.networks')}</label>
        <div className="flex flex-wrap gap-3">
          {RULE_PLATFORMS.map(p => (
            <label key={p} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={r.platforms.includes(p)}
                onChange={e => set({ platforms: e.target.checked ? [...r.platforms, p] : r.platforms.filter(x => x !== p) })}
              />
              {PLATFORM_LABEL[p]}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <Toggle checked={r.require_approval} onChange={v => set({ require_approval: v })} label={t('socialPosts.library.rules.waitForApproval')} />
        <Toggle checked={r.enabled} onChange={v => set({ enabled: v })} label={t('socialPosts.library.rules.enabled')} />
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" className={btnGhost} onClick={() => onDone(false)}>
          {tc('actions.cancel')}
        </button>
        <button type="button" className={btnPrimary} disabled={saving || !r.platforms.length} onClick={save}>
          {saving ? tc('status.saving') : tc('actions.save')}
        </button>
      </div>
    </div>
  )
}
