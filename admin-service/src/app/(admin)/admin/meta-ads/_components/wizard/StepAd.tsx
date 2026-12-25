'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Sparkles } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { api } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { productUrl } from '@/lib/social/product-url'
import { CTA_LABELS, CTA_TYPES, TEXT_LIMITS, type CtaType } from '@/lib/meta-ads/creative-spec'
import type { MadsCopyResult, MadsWizardBootstrap } from '@/lib/meta-ads/campaign-spec'
import { Counter, Field, ImageChoice, ProductSearch, ctaKey, type Product } from '../AdCreativeDialogs'
import { withKind, type Creative, type PickedProduct, type Spec } from './draft'

interface Props {
  spec: Spec
  patch: (p: Partial<Spec>) => void
  b: MadsWizardBootstrap
  product: PickedProduct | null
  setProduct: (p: PickedProduct | null) => void
  canAi: boolean
}

function Suggestions({ title, items, onPick }: { title: string; items: string[]; onPick: (s: string) => void }) {
  if (!items.length) return null
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground-secondary">{title}</p>
      <ul className="space-y-1">
        {items.map(s => (
          <li key={s}>
            <button type="button" className="w-full rounded-lg border border-border-default px-3 py-1.5 max-md:min-h-control text-start text-sm hover:bg-surface-secondary [overflow-wrap:anywhere]" onClick={() => onPick(s)}>
              {s}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function StepAd({ spec, patch, b, product, setProduct, canAi }: Props) {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const c = spec.creative as Creative
  const [copy, setCopy] = useState<MadsCopyResult | null>(null)
  const [writing, setWriting] = useState(false)
  // i18n-keys: admin.marketing.metaAds.cta.*
  const ctaLabel = (x: CtaType) => (t.has(ctaKey(x)) ? t(ctaKey(x)) : CTA_LABELS[x])
  const setC = (p: Partial<Creative>) => patch({ creative: { ...c, ...p } as Creative })
  const set = b.productSets.find(s => s.id === (c.kind === 'catalog' ? c.productSetId : ''))
  const adAbout = ['Facebook and Instagram ad', product && `Product: ${product.name}`, set && `Product set: ${set.name}`, c.link && `Landing page: ${c.link}`, c.message.trim() && `Primary text: ${c.message.trim()}`]
    .filter(Boolean)
    .join('. ')

  function pick(p: Product) {
    setProduct(p)
    patch({
      adName: spec.adName || p.name.slice(0, 200),
      creative: {
        ...c,
        kind: 'image',
        productId: p.id,
        link: productUrl(p.slug),
        headline: p.name.slice(0, TEXT_LIMITS.headline),
        message: c.message || (p.description ?? p.name).replace(/<[^>]+>/g, ' ').trim().slice(0, TEXT_LIMITS.message.recommended),
        imageUrl: p.images[0] ?? (c.kind === 'image' ? c.imageUrl : ''),
      } as Creative,
    })
  }

  async function write() {
    setWriting(true)
    const names = c.kind === 'image' ? (product ? [product.name] : []) : set ? [set.name] : []
    const r = await api<MadsCopyResult & { error?: string }>('/api/admin/meta-ads/campaigns/ai-copy', {
      method: 'POST',
      json: { context: { productNames: names, link: c.link || null, objective: spec.objective, notes: null, facts: [] } },
    })
    setWriting(false)
    if (!r.ok) return toast.error(r.data.error || t('metaAds.wizard.ad.aiFailed'))
    setCopy(r.data)
  }

  const kinds = b.catalog && spec.objective === 'OUTCOME_SALES' ? (['image', 'catalog'] as const) : (['image'] as const)
  return (
    <div className="space-y-4">
      {b.page ? (
        <p className="text-xs text-foreground-muted">
          {t(b.page.instagram ? 'metaAds.dialog.runsFromInstagram' : 'metaAds.dialog.runsFrom', { page: b.page.name ?? b.page.id })}
        </p>
      ) : (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">{t('metaAds.dialog.connectPage')}</p>
      )}

      {/* i18n-keys: admin.marketing.metaAds.wizard.kind.* */}
      {kinds.length > 1 && (
        <FormField label={t('metaAds.wizard.ad.kind')} hint={t(`metaAds.wizard.kind.${c.kind}Hint`)}>
          <SegmentedControl
            ariaLabel={t('metaAds.wizard.ad.kind')}
            value={c.kind}
            onChange={k => patch({ creative: withKind(c, k, b) })}
            options={kinds.map(k => ({ value: k, label: t(`metaAds.wizard.kind.${k}`) }))}
          />
        </FormField>
      )}

      {c.kind === 'catalog' ? (
        <FormField label={t('metaAds.wizard.ad.productSet')} hint={b.productSetsError ?? undefined} error={!b.productSets.length && !b.productSetsError ? t('metaAds.wizard.ad.noProductSets') : undefined} required>
          <AdminSelect
            md
            className="w-full"
            ariaLabel={t('metaAds.wizard.ad.productSet')}
            value={c.productSetId}
            onChange={v => setC({ productSetId: v })}
            placeholder={t('metaAds.wizard.ad.chooseProductSet')}
            options={b.productSets.map(s => ({ value: s.id, label: s.name, hint: s.count != null ? t('metaAds.wizard.ad.productCount', { count: s.count }) : undefined }))}
          />
        </FormField>
      ) : (
        <Field group label={t('metaAds.dialog.productFills')}>
          <ProductSearch onPick={pick} />
          {product && <span className="text-xs text-foreground">{product.name}</span>}
        </Field>
      )}

      <FormField label={t('metaAds.wizard.ad.link')} hint={c.kind === 'catalog' ? t('metaAds.wizard.ad.catalogLinkHint') : t('metaAds.dialog.linkWithUtm')} required>
        {/* i18n-ignore */}
        <TextInput value={c.link} placeholder="https://..." onChange={e => setC({ link: e.target.value.trim() })} />
      </FormField>

      {canAi && (
        <div className="flex flex-wrap items-center gap-2">
          <FormButton type="button" variant="secondary" pending={writing} onClick={write}>
            {writing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {t('metaAds.wizard.ad.writeWithAi')}
          </FormButton>
          <span className="text-xs text-foreground-muted">{t('metaAds.wizard.ad.writeWithAiHint')}</span>
        </div>
      )}
      {copy && (
        <div className="space-y-3 rounded-xl border border-border-default p-3">
          <p className="text-xs text-foreground-muted">{t('metaAds.wizard.ad.suggestionsHint', { dropped: copy.dropped, count: String(copy.dropped) })}</p>
          <Suggestions title={t('metaAds.dialog.primaryText')} items={copy.primaryTexts} onPick={s => setC({ message: s })} />
          <Suggestions title={t('metaAds.dialog.headline')} items={copy.headlines} onPick={s => setC({ headline: s })} />
          <Suggestions title={t('metaAds.dialog.description')} items={copy.descriptions} onPick={s => setC({ description: s })} />
        </div>
      )}

      <Field label={t('metaAds.dialog.primaryText')} counter={<Counter n={c.message.length} max={TEXT_LIMITS.message.max} recommended={TEXT_LIMITS.message.recommended} />}>
        {canAi ? (
          <AIEnrichButton fieldLabel={t('metaAds.dialog.primaryText')} value={c.message} onChange={v => setC({ message: v })} scope="meta_ads_campaigns:write" format="ad_text" maxLength={TEXT_LIMITS.message.recommended} context={adAbout} write broadcast multiline>
            <TextArea rows={3} maxLength={TEXT_LIMITS.message.max} value={c.message} onChange={e => setC({ message: e.target.value })} />
          </AIEnrichButton>
        ) : (
          <TextArea rows={3} maxLength={TEXT_LIMITS.message.max} value={c.message} onChange={e => setC({ message: e.target.value })} />
        )}
      </Field>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label={c.kind === 'catalog' ? t('metaAds.wizard.ad.headlineOptional') : t('metaAds.dialog.headline')} counter={<Counter n={(c.headline ?? '').length} max={TEXT_LIMITS.headline} />}>
          {canAi ? (
            <AIEnrichButton fieldLabel={t('metaAds.dialog.headline')} value={c.headline ?? ''} onChange={v => setC({ headline: v.slice(0, TEXT_LIMITS.headline) })} scope="meta_ads_campaigns:write" format="ad_headline" maxLength={TEXT_LIMITS.headline} context={adAbout} write broadcast>
              <TextInput className="pe-9" maxLength={TEXT_LIMITS.headline} value={c.headline ?? ''} onChange={e => setC({ headline: e.target.value })} />
            </AIEnrichButton>
          ) : (
            <TextInput maxLength={TEXT_LIMITS.headline} value={c.headline ?? ''} onChange={e => setC({ headline: e.target.value })} />
          )}
        </Field>
        <Field label={t('metaAds.dialog.descriptionOptional')} counter={<Counter n={(c.description ?? '').length} max={TEXT_LIMITS.description} />}>
          {canAi ? (
            <AIEnrichButton fieldLabel={t('metaAds.dialog.description')} value={c.description ?? ''} onChange={v => setC({ description: v.slice(0, TEXT_LIMITS.description) })} scope="meta_ads_campaigns:write" format="ad_text" maxLength={TEXT_LIMITS.description} context={adAbout} write broadcast>
              <TextInput className="pe-9" maxLength={TEXT_LIMITS.description} value={c.description ?? ''} onChange={e => setC({ description: e.target.value })} />
            </AIEnrichButton>
          ) : (
            <TextInput maxLength={TEXT_LIMITS.description} value={c.description ?? ''} onChange={e => setC({ description: e.target.value })} />
          )}
        </Field>
      </div>
      <Field group label={t('metaAds.dialog.button')}>
        <AdminSelect md className="w-full" ariaLabel={t('metaAds.dialog.button')} value={c.cta} onChange={v => setC({ cta: v as CtaType })} options={CTA_TYPES.map(x => ({ value: x, label: ctaLabel(x) }))} />
      </Field>
      {c.kind === 'image' && (
        <div className="space-y-1">
          <p className="text-xs text-foreground-muted">{t('metaAds.dialog.imageHint')}</p>
          <ImageChoice photos={product?.images ?? []} value={c.imageUrl} onChange={imageUrl => setC({ imageUrl })} prompt={product ? `${product.name}, lifestyle product photo for a Facebook ad` : ''} />
        </div>
      )}
    </div>
  )
}
