'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect, { type SelectOption } from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { Badge, Section, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { PRODUCT_KINDS } from '@/lib/channel-standard/kinds'
import type { ConversionsPayload, RuleView } from '@/lib/channel-standard/report'
import type { FamilyMode, ResolvedRule, RuleSettings, StandardChannel } from '@/lib/channel-standard/types'
import ConversionsPreview, { ProductSearch, type PickedProduct } from './ConversionsPreview'

type T = ReturnType<typeof useTranslations<'admin.customers'>>
type Scope = 'channel' | 'category' | 'product'

interface Category {
  id: string
  name: string
  parent_category_id: string | null
}

/** A rule as edited: '' inherits from the scope above. */
interface Draft {
  mode: FamilyMode | ''
  overflow: string
  channelCategory: string
  kind: string
  title: string
  images: string
  placeholderParcel: string
  gtin: string
}

const NAME: Record<StandardChannel, string> = { amazon: 'Amazon', flipkart: 'Flipkart', myntra: 'Myntra', ajio: 'AJIO' }
const WRITE_SCOPE: Record<StandardChannel, string> = { amazon: 'amazon:write', flipkart: 'flipkart:write', myntra: 'myntra:write', ajio: 'ajio:write' }

const draftOf = (r?: RuleView | null): Draft => ({
  mode: r?.mode ?? '',
  overflow: r?.settings.overflow ?? '',
  channelCategory: r?.channelCategory ?? '',
  kind: r?.settings.kind ?? '',
  title: r?.settings.title ?? '',
  images: r?.settings.images ?? '',
  placeholderParcel: r?.settings.placeholderParcel ?? '',
  gtin: r?.settings.gtin ?? '',
})

function inputOf(scope: Scope, d: Draft, base: RuleSettings | undefined, target: { categoryId?: string; productId?: string }) {
  const settings: Record<string, unknown> = { ...(base ?? {}) }
  for (const k of ['overflow', 'kind', 'title', 'images', 'placeholderParcel', 'gtin'] as const) {
    if (d[k]) settings[k] = d[k]
    else delete settings[k]
  }
  return { scope, ...target, mode: d.mode || null, channelCategory: d.channelCategory.trim() || null, settings }
}

/** Category options labelled with their path ("Parent › Child"). */
function categoryOptions(cats: Category[]): SelectOption[] {
  const byId = new Map(cats.map(c => [c.id, c]))
  const path = (c: Category, seen = new Set<string>()): string => {
    const parent = c.parent_category_id ? byId.get(c.parent_category_id) : null
    if (!parent || seen.has(parent.id)) return c.name
    seen.add(c.id)
    return `${path(parent, seen)} › ${c.name}`
  }
  return cats.map(c => ({ value: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label))
}

// i18n-keys: admin.customers.channels.conversions.mode.*
const modeLabel = (t: T, m: string) => t(`channels.conversions.mode.${m}`)

function RuleForm({ channel, scope, initial, defaults, saving, onSave, onCancel, t }: {
  channel: StandardChannel
  scope: Scope
  initial: Draft
  defaults: ResolvedRule
  saving: boolean
  onSave: (d: Draft) => void
  onCancel?: () => void
  t: T
}) {
  const [d, setD] = useState<Draft>(initial)
  const set = (k: keyof Draft) => (v: string) => setD(x => ({ ...x, [k]: v }))
  const inherit = scope === 'channel' ? t('channels.conversions.default') : t('channels.conversions.inherit')
  const opts = (key: string, values: string[], dflt: string): SelectOption[] => [
    { value: '', label: `${inherit} (${t(`channels.conversions.${key}.${dflt}`)})` },
    // i18n-keys: admin.customers.channels.conversions.overflow.* admin.customers.channels.conversions.images.* admin.customers.channels.conversions.parcel.* admin.customers.channels.conversions.gtin.*
    ...values.map(v => ({ value: v, label: t(`channels.conversions.${key}.${v}`) })),
  ]
  const modes: FamilyMode[] = scope === 'channel' ? ['family', 'split', 'standalone'] : ['family', 'split', 'standalone', 'exclude']
  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
      {scope === 'channel' ? (
        <SegmentedControl
          ariaLabel={t('channels.conversions.field.mode')}
          options={modes.map(m => ({ value: m, label: modeLabel(t, m) }))}
          value={d.mode || defaults.mode}
          onChange={v => setD(x => ({ ...x, mode: v }))}
        />
      ) : (
        <AdminSelect
          label={t('channels.conversions.field.mode')}
          value={d.mode}
          options={[{ value: '', label: inherit }, ...modes.map(m => ({ value: m, label: modeLabel(t, m) }))]}
          onChange={v => setD(x => ({ ...x, mode: v as FamilyMode | '' }))}
        />
      )}
      {/* i18n-keys: admin.customers.channels.conversions.modeHint.* */}
      <p className="text-xs text-foreground-muted">{t(`channels.conversions.modeHint.${d.mode || defaults.mode}`)}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <AdminSelect label={t('channels.conversions.field.overflow')} hint={t('channels.conversions.field.overflowHint')} value={d.overflow} options={opts('overflow', ['merge', 'split', 'standalone'], defaults.overflow)} onChange={set('overflow')} />
        <AdminSelect
          label={t('channels.conversions.field.kind')}
          hint={t('channels.conversions.field.kindHint')}
          value={d.kind}
          // i18n-keys: admin.customers.channels.conversions.kind.*
          options={[{ value: '', label: t('channels.conversions.kindAuto') }, ...PRODUCT_KINDS.map(k => ({ value: k, label: t(`channels.conversions.kind.${k}`) }))]}
          onChange={set('kind')}
        />
        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="block text-sm font-medium text-foreground">{channel === 'amazon' ? t('channels.conversions.field.productType') : t('channels.conversions.field.channelCategory', { channel: NAME[channel] })}</span>
            <input value={d.channelCategory} onChange={e => set('channelCategory')(e.target.value)} className={inputCls} placeholder={channel === 'amazon' ? 'SCREWDRIVER' : ''} />
          </label>
          <p className="text-xs text-foreground-muted">{channel === 'amazon' ? t('channels.conversions.field.productTypeHint') : t('channels.conversions.field.channelCategoryHint')}</p>
        </div>
        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="block text-sm font-medium text-foreground">{t('channels.conversions.field.title')}</span>
            <input value={d.title} onChange={e => set('title')(e.target.value)} className={inputCls} placeholder={defaults.title} />
          </label>
          <p className="text-xs text-foreground-muted">{t('channels.conversions.field.titleHint')}</p>
        </div>
        <AdminSelect label={t('channels.conversions.field.images')} value={d.images} options={opts('images', ['unit_first', 'family'], defaults.images)} onChange={set('images')} />
        <AdminSelect label={t('channels.conversions.field.parcel')} hint={t('channels.conversions.field.parcelHint')} value={d.placeholderParcel} options={opts('parcel', ['warn', 'block'], defaults.placeholderParcel)} onChange={set('placeholderParcel')} />
        {channel === 'amazon' && <AdminSelect label={t('channels.conversions.field.gtin')} hint={t('channels.conversions.field.gtinHint')} value={d.gtin} options={opts('gtin', ['exempt_brands', 'block'], defaults.gtin)} onChange={set('gtin')} />}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={btnPrimary} disabled={saving} onClick={() => onSave(d)}>
          {saving ? t('channels.conversions.saving') : t('channels.conversions.save')}
        </button>
        {onCancel && (
          <button type="button" className={btnGhost} onClick={onCancel}>
            {t('channels.conversions.cancel')}
          </button>
        )}
      </div>
    </div>
  )
}

const summary = (t: T, r: RuleView) =>
  [r.mode ? modeLabel(t, r.mode) : t('channels.conversions.inherit'), r.channelCategory, r.settings.overflow && t(`channels.conversions.overflow.${r.settings.overflow}`), r.settings.kind && t(`channels.conversions.kind.${r.settings.kind}`)]
    .filter(Boolean)
    .join(' · ')

/** The Conversions tab: how this store's products convert for one marketplace, per catalogue, category and product. */
export default function ConversionsPanel({ channel }: { channel: StandardChannel }) {
  const t = useTranslations('admin.customers')
  const base = `/api/admin/channels/${channel}/conversions`
  const canWrite = useCanWrite(WRITE_SCOPE[channel])
  const toast = useActionToast()
  const confirm = useConfirm()
  const [data, setData] = useState<ConversionsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cats, setCats] = useState<Category[]>([])
  const [saving, setSaving] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [newCategory, setNewCategory] = useState('')
  const [newProduct, setNewProduct] = useState<PickedProduct | null>(null)

  const load = useCallback(async () => {
    const r = await api<ConversionsPayload>(base)
    if (r.ok) {
      setData(r.data)
      setError(null)
    } else setError(r.data.error || t('channels.conversions.loadFailed'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  useEffect(() => {
    load()
    api<{ categories: Category[] }>('/api/categories').then(r => r.ok && setCats(r.data.categories ?? []))
  }, [load])

  const catOptions = useMemo(() => categoryOptions(cats), [cats])
  const own = data?.rules.find(r => r.scope === 'channel') ?? null
  const byScope = (s: Scope) => data?.rules.filter(r => r.scope === s) ?? []

  async function save(key: string, scope: Scope, d: Draft, rule: RuleView | null, target: { categoryId?: string; productId?: string }) {
    setSaving(key)
    const r = await api(base, { method: 'PUT', json: inputOf(scope, d, rule?.settings, target) })
    setSaving(null)
    if (!r.ok) return toast.error(r.data.error || t('channels.conversions.saveFailed'))
    toast.success(t('channels.conversions.saved'))
    setEditing(null)
    setNewCategory('')
    setNewProduct(null)
    load()
  }

  async function remove(r: RuleView) {
    const ok = await confirm({ title: t('channels.conversions.removeTitle'), message: t('channels.conversions.removeBody', { target: r.target ?? t('channels.conversions.wholeCatalogue') }), variant: 'danger' })
    if (!ok) return
    const res = await api(`${base}?id=${r.id}`, { method: 'DELETE' })
    if (!res.ok) return toast.error(res.data.error || t('channels.conversions.saveFailed'))
    toast.success(t('channels.conversions.removed'))
    load()
  }

  const ruleRows = (scope: Scope) =>
    byScope(scope).map(r =>
      editing === r.id ? (
        <RuleForm key={r.id} channel={channel} scope={scope} initial={draftOf(r)} defaults={data!.defaults} saving={saving === r.id} t={t} onCancel={() => setEditing(null)}
          onSave={d => save(r.id, scope, d, r, scope === 'category' ? { categoryId: r.categoryId! } : { productId: r.productId! })} />
      ) : (
        <div key={r.id} className="flex items-center gap-3 rounded-lg border border-border-default px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground" title={r.target ?? ''}>{r.target ?? '-'}</p>
            <p className="truncate text-xs text-foreground-muted">{summary(t, r)}</p>
          </div>
          {r.mode === 'exclude' && <Badge tone="red">{modeLabel(t, 'exclude')}</Badge>}
          {canWrite && (
            <>
              <IconButton icon={Pencil} label={t('channels.conversions.edit')} size="sm" onClick={() => setEditing(r.id)} />
              <IconButton icon={Trash2} label={t('channels.conversions.remove')} size="sm" variant="danger" onClick={() => remove(r)} />
            </>
          )}
        </div>
      )
    )

  if (error) return <Section title={t('channels.conversions.title')}><ErrorState body={error} /></Section>
  if (!data) return <Section title={t('channels.conversions.title')}><LoadingLines lines={6} /></Section>

  return (
    <div className="space-y-6 max-md:space-y-4">
      <Section title={t('channels.conversions.title')}>
        <div className="space-y-4">
          <p className="text-xs text-foreground-muted">
            {t('channels.conversions.intro', { channel: NAME[channel] })}{' '}
            {data.limits.maxAxes > 1 ? t('channels.conversions.limitsTwo', { channel: NAME[channel] }) : t('channels.conversions.limitsOne', { channel: NAME[channel] })}
            {data.limits.wholeRupees ? ` ${t('channels.conversions.wholeRupees')}` : ''}
          </p>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('channels.conversions.wholeCatalogue')}</h3>
              {own && canWrite && <button type="button" className={btnGhost} onClick={() => remove(own)}>{t('channels.conversions.reset')}</button>}
            </div>
            {canWrite ? (
              <RuleForm key={own?.updatedAt ?? 'default'} channel={channel} scope="channel" initial={draftOf(own)} defaults={data.defaults} saving={saving === 'channel'} t={t} onSave={d => save('channel', 'channel', d, own, {})} />
            ) : (
              <p className="text-sm text-foreground-secondary">{modeLabel(t, own?.mode ?? data.defaults.mode)}</p>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">{t('channels.conversions.categories')}</h3>
            <p className="text-xs text-foreground-muted">{t('channels.conversions.categoriesHint')}</p>
            {ruleRows('category')}
            {canWrite && (
              <div className="space-y-2">
                <AdminSelect ariaLabel={t('channels.conversions.addCategory')} className="sm:w-80" value={newCategory} placeholder={t('channels.conversions.addCategory')}
                  options={catOptions.filter(o => !byScope('category').some(r => r.categoryId === o.value))} onChange={setNewCategory} />
                {newCategory && (
                  <RuleForm key={newCategory} channel={channel} scope="category" initial={draftOf()} defaults={data.defaults} saving={saving === 'new-category'} t={t} onCancel={() => setNewCategory('')}
                    onSave={d => save('new-category', 'category', d, null, { categoryId: newCategory })} />
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">{t('channels.conversions.products')}</h3>
            <p className="text-xs text-foreground-muted">{t('channels.conversions.productsHint')}</p>
            {ruleRows('product')}
            {canWrite && (
              <div className="space-y-2">
                <ProductSearch channel={channel} onPick={setNewProduct} placeholder={t('channels.conversions.addProduct')} />
                {newProduct && (
                  <>
                    <p className="text-sm text-foreground">{newProduct.name}</p>
                    <RuleForm key={newProduct.id} channel={channel} scope="product" initial={draftOf()} defaults={data.defaults} saving={saving === 'new-product'} t={t} onCancel={() => setNewProduct(null)}
                      onSave={d => save('new-product', 'product', d, null, { productId: newProduct.id })} />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </Section>
      <Section title={t('channels.conversions.checkTitle')}>
        <ConversionsPreview channel={channel} />
      </Section>
    </div>
  )
}
