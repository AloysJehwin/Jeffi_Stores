'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { RefreshCw } from 'lucide-react'
import { Badge, FormButton, FormField, NumberInput, SegmentedControl, TextInput } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import ProductOnChannels from '@/components/admin/channels/ProductOnChannels'
import IconButton from '@/components/ui/IconButton'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ATTRIBUTES, type AttributeDef } from '@/lib/channel-standard/attributes'
import { inferAxisKind } from '@/lib/channel-standard/axes'
import { KINDS, isProductKind, kindFromCategories, requiredKeys } from '@/lib/channel-standard/kinds'
import { AXIS_KINDS, STANDARD_CHANNELS, type FamilyMode, type FormPlace, type ProductKind, type StandardChannel, type StandardIssue } from '@/lib/channel-standard/types'

interface ChannelResult {
  channel: StandardChannel
  kind: string
  mode: FamilyMode
  productType: string | null
  groups: { standalone: boolean; fixed: string[]; theme: string | null }[]
  notes: string[]
  issues: StandardIssue[]
}

interface Check {
  channels: ChannelResult[]
  business: { name: string | null; address: string | null } | null
}

export interface ChannelsTabProps {
  /** Null while the product is unsaved. */
  productId: string | null
  /** Only fetch while the tab is showing. */
  active: boolean
  /** Changes when the product was saved: the check reads the saved product. */
  refreshKey: number
  standardAttributes: Record<string, string>
  onAttributeChange: (key: string, value: string) => void
  /** '' = read from the variant label. */
  variantAxis: string
  subVariantAxis: string
  onVariantAxisChange: (v: string) => void
  onSubVariantAxisChange: (v: string) => void
  hasVariants: boolean
  hasSubVariants: boolean
  variantLabel: string
  subVariantLabel: string
  /** Category names, root first. */
  categoryNames: string[]
  /** Reads and writes the manufacturer / packer inputs of the Details tab. */
  getField: (key: string) => string
  setField: (key: string, value: string) => void
  goToTab: (place: FormPlace) => void
}

const PARTY_PAIRS: [string, string][] = [
  ['manufacturer_name', 'name'],
  ['manufacturer_address', 'address'],
  ['packer_name', 'name'],
  ['packer_address', 'address'],
]

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')

export default function ChannelsTab(p: ChannelsTabProps) {
  const t = useTranslations('admin.commerce')
  const [check, setCheck] = useState<Check | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [channel, setChannel] = useState<StandardChannel>('amazon')
  const [more, setMore] = useState(false)
  const [, bump] = useState(0)

  useEffect(() => {
    if (!p.productId || !p.active) return
    let stale = false
    setLoading(true)
    fetch(`/api/admin/products/${p.productId}/channel-check`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Check) => {
        if (stale) return
        setCheck(j)
        setFailed(false)
      })
      .catch(() => !stale && setFailed(true))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [p.productId, p.active, p.refreshKey, reload])
  useLiveRefresh(() => {
    if (!p.productId || !p.active) return
    fetch(`/api/admin/products/${p.productId}/channel-check`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then((j: Check | null) => {
        if (!j) return
        setCheck(j)
        setFailed(false)
      })
      .catch(() => {})
  })

  const kind: ProductKind = useMemo(() => {
    const k = check?.channels[0]?.kind
    return isProductKind(k) ? k : p.categoryNames.length ? kindFromCategories(p.categoryNames) : 'general'
  }, [check, p.categoryNames])

  const { primary, rest } = useMemo(() => {
    const spec = KINDS[kind]
    const want = new Set<string>(spec.recommends)
    for (const c of STANDARD_CHANNELS) for (const k of requiredKeys(kind, c, p.standardAttributes)) want.add(k)
    const required = new Set<string>(STANDARD_CHANNELS.flatMap(c => requiredKeys(kind, c, p.standardAttributes)))
    const stored = ATTRIBUTES.filter(a => !a.column)
    return {
      primary: stored.filter(a => want.has(a.key)).map(a => ({ a, required: required.has(a.key) })),
      rest: stored.filter(a => !want.has(a.key)),
    }
  }, [kind, p.standardAttributes])

  const current = check?.channels.find(c => c.channel === channel) ?? null
  const issues = current ? [...current.issues].sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error')) : []
  const errorCount = issues.filter(i => i.severity === 'error').length
  const placeName = (place: FormPlace) => t(`productForm.channels.places.${place}`)

  const partyEmpty = PARTY_PAIRS.some(([k]) => !p.getField(k).trim())
  const business = check?.business
  const canFill = !!business && (business.name || business.address) && partyEmpty
  const fillFromBusiness = () => {
    if (!business) return
    for (const prefix of ['manufacturer', 'packer']) {
      for (const [k, part] of PARTY_PAIRS.filter(([key]) => key.startsWith(prefix))) {
        const v = part === 'name' ? business.name : business.address
        if (v && !p.getField(k).trim()) p.setField(k, v)
      }
    }
    bump(n => n + 1)
  }

  const badge = (c: ChannelResult) => {
    if (c.mode === 'exclude') return <Badge>{t('productForm.channels.notListed')}</Badge>
    const n = c.issues.filter(i => i.severity === 'error').length
    return n ? <Badge tone="red">{t('productForm.channels.toFix', { count: n })}</Badge> : <Badge tone="green">{t('productForm.channels.ready')}</Badge>
  }

  const input = (a: AttributeDef) => {
    const v = p.standardAttributes[a.key] ?? ''
    const id = `pf_attr_${a.key}`
    if (a.type === 'enum')
      return <AdminSelect id={id} value={v} onChange={x => p.onAttributeChange(a.key, x)} options={[{ value: '', label: '—' }, ...(a.options ?? [])]} placeholder="—" />
    if (a.type === 'boolean')
      return (
        <SegmentedControl
          ariaLabel={a.label}
          value={v || 'unset'}
          onChange={x => p.onAttributeChange(a.key, x === 'unset' ? '' : x)}
          options={[
            { value: 'yes', label: t('productForm.channels.yes') },
            { value: 'no', label: t('productForm.channels.no') },
            { value: 'unset', label: t('productForm.channels.notSet') },
          ]}
        />
      )
    if (a.type === 'number') return <NumberInput id={id} min={0} value={v} onChange={e => p.onAttributeChange(a.key, e.target.value)} />
    return <TextInput id={id} value={v} maxLength={500} placeholder={a.units ? a.units.join(' / ') : undefined} onChange={e => p.onAttributeChange(a.key, e.target.value)} />
  }

  const field = (a: AttributeDef, required: boolean) => (
    <FormField key={a.key} label={a.label} htmlFor={`pf_attr_${a.key}`} hint={a.help} required={required}>
      {input(a)}
    </FormField>
  )

  const axisOptions = (label: string) => [
    { value: '', label: t('productForm.channels.axisAuto', { kind: cap(inferAxisKind(label)) }) },
    ...AXIS_KINDS.map(k => ({ value: k, label: cap(k) })),
  ]

  const listing = (c: ChannelResult) => {
    if (c.mode === 'exclude') return t('productForm.channels.mode.exclude')
    const parts = [t('productForm.channels.listings', { count: c.groups.length, n: formatNumber(c.groups.length), mode: t(`productForm.channels.mode.${c.mode}`) })]
    const fixed = c.groups[0]?.fixed ?? []
    if (c.mode === 'split' && fixed.length) parts[0] += ` (${t('productForm.channels.onePer', { by: fixed.join(', ') })})`
    const theme = c.groups.find(g => g.theme)?.theme
    if (theme) parts.push(t('productForm.channels.theme', { theme }))
    if (c.productType) parts.push(t('productForm.channels.productType', { type: c.productType }))
    return parts.join(' · ')
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {p.productId && <ProductOnChannels productId={p.productId} active={p.active} version={p.refreshKey} />}
      <section className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('productForm.channels.title')}</h3>
          {p.productId && (
            <div className="ms-auto">
              <IconButton icon={RefreshCw} label={t('productForm.channels.checkAgain')} busy={loading} onClick={() => setReload(n => n + 1)} />
            </div>
          )}
        </div>
        {!p.productId ? (
          <p className="text-sm text-foreground-muted">{t('productForm.channels.unsaved')}</p>
        ) : failed ? (
          <p className="text-sm text-red-600 dark:text-red-400">{t('productForm.channels.loadError')}</p>
        ) : !check ? (
          <p className="text-sm text-foreground-muted">{t('productForm.channels.checking')}</p>
        ) : (
          <>
            <SegmentedControl<StandardChannel>
              ariaLabel={t('productForm.channels.title')}
              value={channel}
              onChange={setChannel}
              options={STANDARD_CHANNELS.map(c => ({ value: c, label: t(`productForm.channels.names.${c}`) }))}
            />
            {current ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {badge(current)}
                  <span className="text-foreground-secondary">{listing(current)}</span>
                </div>
                {current.mode !== 'exclude' &&
                  (issues.length === 0 ? (
                    <p className="text-sm text-foreground-muted">{t('productForm.channels.nothingToFix')}</p>
                  ) : (
                    <ul className="divide-y divide-border-default rounded-lg border border-border-default">
                      {issues.map((i, n) => (
                        <li key={`${i.code}-${i.unitKey ?? ''}-${i.field}-${n}`} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                          <Badge tone={i.severity === 'error' ? 'red' : 'amber'}>{t(`productForm.channels.${i.severity}`)}</Badge>
                          <span className="min-w-0 flex-1 break-words text-foreground">{i.message}</span>
                          {i.place !== 'channels' && (
                            <button type="button" onClick={() => p.goToTab(i.place)} className="text-xs font-medium text-accent-500 hover:underline">
                              {t('productForm.channels.fixIn', { place: placeName(i.place) })}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  ))}
                {errorCount === 0 && current.notes.length > 0 && <p className="text-xs text-foreground-muted">{current.notes.join(' ')}</p>}
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('productForm.channels.attributesTitle')}</h3>
        <p className="text-xs text-foreground-muted">{t('productForm.channels.attributesHint', { kind: KINDS[kind].label })}</p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{primary.map(({ a, required }) => field(a, required))}</div>
        {rest.length > 0 && (
          <>
            <FormButton type="button" variant="secondary" onClick={() => setMore(m => !m)} aria-expanded={more}>
              {more ? t('productForm.channels.fewerAttributes') : t('productForm.channels.moreAttributes')}
            </FormButton>
            {more && <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{rest.map(a => field(a, false))}</div>}
          </>
        )}
      </section>

      {(p.hasVariants || p.hasSubVariants) && (
        <section className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('productForm.channels.axesTitle')}</h3>
          <p className="text-xs text-foreground-muted">{t('productForm.channels.axesHint')}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {p.hasVariants && (
              <FormField label={t('productForm.channels.variantAxis', { label: p.variantLabel || t('productForm.channels.unnamed') })} htmlFor="pf_variant_axis">
                <AdminSelect id="pf_variant_axis" value={p.variantAxis} onChange={p.onVariantAxisChange} options={axisOptions(p.variantLabel)} />
              </FormField>
            )}
            {p.hasSubVariants && (
              <FormField label={t('productForm.channels.subVariantAxis', { label: p.subVariantLabel || t('productForm.channels.unnamed') })} htmlFor="pf_sub_variant_axis">
                <AdminSelect id="pf_sub_variant_axis" value={p.subVariantAxis} onChange={p.onSubVariantAxisChange} options={axisOptions(p.subVariantLabel)} />
              </FormField>
            )}
          </div>
        </section>
      )}

      {canFill && (
        <section className="space-y-2 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
          <p className="text-xs text-foreground-muted">{t('productForm.channels.businessHint', { name: business?.name ?? '' })}</p>
          <FormButton type="button" variant="secondary" onClick={fillFromBusiness}>
            {t('productForm.channels.useBusiness')}
          </FormButton>
        </section>
      )}
    </div>
  )
}
