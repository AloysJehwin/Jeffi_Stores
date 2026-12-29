'use client'

import { useState, useMemo, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import AdminSelect from './AdminSelect'
import * as Icons from 'lucide-react'
import Toggle from '@/components/ui/Toggle'
import AIEnrichButton from './AIEnrichButton'
import ImageUrlInput from './ImageUrlInput'
import GoogleTaxonomyPicker from './GoogleTaxonomyPicker'
import EntityProfileFields from './EntityProfileFields'
import CategoryFaqEditor from './CategoryFaqEditor'
import { CATEGORY_PROFILE_FIELDS } from '@/lib/catalog/category-fields'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { RequireWrite, RequireAi } from '@/contexts/AdminScopesContext'
import { useEditSession } from '@/hooks/useEditSession'
import { DraftLockBanner, FormButton, FormFooter, FormSection, LockedFieldset, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useOffSaleConfirm } from '@/hooks/useOffSaleConfirm'
import type { DraftLockState } from '@/lib/client/draft-lock-client'
import { submittedData } from '@/lib/client/submitted-data'

const ICON_OPTIONS = [
  'Anchor',
  'Anvil',
  'Aperture',
  'Axe',
  'Battery',
  'BatteryCharging',
  'Bolt',
  'Box',
  'Boxes',
  'Brush',
  'Cable',
  'CircuitBoard',
  'Cog',
  'Cpu',
  'Disc',
  'Disc2',
  'Drill',
  'Filter',
  'Flame',
  'Flashlight',
  'FlaskConical',
  'Forklift',
  'Gauge',
  'Grip',
  'Hammer',
  'Hexagon',
  'HardHat',
  'Layers',
  'Link',
  'Link2',
  'Magnet',
  'Microchip',
  'Nut',
  'Package',
  'Paintbrush',
  'PaintRoller',
  'PencilRuler',
  'Pickaxe',
  'Pipette',
  'Plug',
  'PlugZap',
  'Ruler',
  'Satellite',
  'ScanLine',
  'Scissors',
  'Settings',
  'Shield',
  'Shovel',
  'Spade',
  'SprayCan',
  'TestTube',
  'Thermometer',
  'ToolCase',
  'Toolbox',
  'Truck',
  'Warehouse',
  'Weight',
  'Wind',
  'Wrench',
  'Zap',
]

interface Category {
  id: string
  name: string
  parent_category_id: string | null
  return_allowed?: boolean | null
  return_window_days?: number | null
  replacement_allowed?: boolean | null
  replacement_window_days?: number | null
}

interface CategoryFormProps {
  categories: Category[]
  action: (formData: FormData) => Promise<void>
  category?: any
  backUrl?: string
  isDraft?: boolean
  submitLabel?: string
  /** Server action to discard the draft (receives FormData with intent=discard). */
  discardAction?: (formData: FormData) => Promise<void>
  /** Draft lock state from the server (initialDraftLock), so a non-holder renders read-only. */
  initialLock?: DraftLockState | null
  /** The draft being edited (its lock id); the category id for a create-draft. */
  lockId?: string | null
  /** Products on sale that go off with the category. */
  onSale?: number
}

function IconPreview({ name, className }: { name: string; className?: string }) {
  const Icon = (Icons as any)[name] as React.FC<{ className?: string }> | undefined
  if (!Icon) return <Icons.Package className={className} />
  return <Icon className={className} />
}

const NAME_MAP: Record<string, string> = {
  bolt: 'Bolt',
  bolts: 'Bolt',
  screw: 'Cog',
  screws: 'Cog',
  screwdriver: 'Wrench',
  nut: 'Nut',
  nuts: 'Nut',
  washer: 'Disc',
  washers: 'Disc',
  drill: 'Drill',
  hammer: 'Hammer',
  hammers: 'Hammer',
  wrench: 'Wrench',
  wrenches: 'Wrench',
  torque: 'Wrench',
  adjustable: 'Wrench',
  plier: 'Grip',
  pliers: 'Grip',
  socket: 'Hexagon',
  sockets: 'Hexagon',
  hand: 'Toolbox',
  measuring: 'Ruler',
  measure: 'Ruler',
  gauge: 'Gauge',
  meter: 'Gauge',
  cutting: 'Scissors',
  blade: 'Scissors',
  saw: 'Scissors',
  cutter: 'Scissors',
  abrasive: 'ScanLine',
  abrasives: 'ScanLine',
  grinding: 'ScanLine',
  sandpaper: 'ScanLine',
  welding: 'Flame',
  weld: 'Flame',
  aluminum: 'Flame',
  belt: 'Link',
  belts: 'Link',
  chain: 'Link2',
  chains: 'Link2',
  coupling: 'Boxes',
  couplings: 'Boxes',
  threaded: 'Anchor',
  rod: 'Anchor',
  rods: 'Anchor',
  anchor: 'Anchor',
  anchors: 'Anchor',
  hose: 'Waves',
  clamp: 'Waves',
  clamps: 'Waves',
  clip: 'Waves',
  crimping: 'Zap',
  terminal: 'Zap',
  terminals: 'Zap',
  cable: 'Cable',
  wire: 'Cable',
  electrical: 'PlugZap',
  electric: 'PlugZap',
  bearing: 'Aperture',
  bearings: 'Aperture',
  pulley: 'Disc',
  wheel: 'Disc',
  wheels: 'Disc',
  transmission: 'Cog',
  drive: 'Cog',
  fastener: 'Bolt',
  fasteners: 'Bolt',
  safety: 'Shield',
  protective: 'Shield',
  protection: 'Shield',
  lubricant: 'FlaskConical',
  lubricants: 'FlaskConical',
  chemical: 'FlaskConical',
  chemicals: 'FlaskConical',
  oil: 'FlaskConical',
  grease: 'FlaskConical',
  handling: 'Truck',
  lifting: 'Truck',
  trolley: 'Truck',
  pipe: 'Filter',
  pipes: 'Filter',
  plumbing: 'Filter',
  valve: 'Filter',
  valves: 'Filter',
  fitting: 'Filter',
  fittings: 'Filter',
  motor: 'Cpu',
  motors: 'Cpu',
  engine: 'Cpu',
  pneumatic: 'Cpu',
  hydraulic: 'Cpu',
  cylinder: 'Cpu',
  paint: 'Paintbrush',
  coating: 'PaintRoller',
  brush: 'Paintbrush',
  spring: 'Magnet',
  springs: 'Magnet',
  coil: 'Magnet',
  tool: 'Wrench',
  tools: 'Wrench',
  equipment: 'Toolbox',
  industrial: 'Factory',
  component: 'Boxes',
  components: 'Boxes',
}

// Abroad: no HSN, GST or cash-on-delivery defaults; the tax class stays.
const INDIA_FIELDS = new Set(['default_hsn_code', 'hsn_prefixes', 'default_gst_rate', 'default_uqc', 'cod_allowed'])

// `id` is the section name in the field specs; `key` picks the displayed words.
const CATEGORY_SECTIONS = [
  { id: 'Display', key: 'display' },
  { id: 'SEO', key: 'seo' },
  { id: 'Tax', key: 'tax' },
  { id: 'Fulfilment', key: 'fulfilment' },
] as const

/** Every category as an indented tree (depth-first), leaving out `excludeId` and everything under it. */
function parentOptions(categories: Category[], excludeId?: string | null): Array<{ value: string; label: string }> {
  const kids = new Map<string | null, Category[]>()
  for (const c of categories) {
    const k = c.parent_category_id ?? null
    kids.set(k, [...(kids.get(k) ?? []), c])
  }
  const out: Array<{ value: string; label: string }> = []
  const walk = (parent: string | null, depth: number) => {
    for (const c of kids.get(parent) ?? []) {
      if (c.id === excludeId) continue
      out.push({ value: c.id, label: `${'    '.repeat(depth)}${depth ? '└ ' : ''}${c.name}` })
      if (depth < 12) walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  // Orphans (parent not in the list, e.g. a draft parent) still show, at the top level.
  const seen = new Set(out.map(o => o.value))
  for (const c of categories) {
    if (seen.has(c.id) || c.id === excludeId) continue
    if (c.parent_category_id && categories.some(p => p.id === c.parent_category_id)) continue
    out.push({ value: c.id, label: c.name })
    seen.add(c.id)
  }
  return out
}

function resolveIconByName(name: string): string {
  const lower = name.toLowerCase()
  const words = lower.split(/[\s\-_&]+/)
  for (const word of words) {
    if (NAME_MAP[word]) return NAME_MAP[word]
  }
  for (const [key, val] of Object.entries(NAME_MAP)) {
    if (lower.includes(key)) return val
  }
  return 'Package'
}

export default function CategoryForm({
  categories,
  action,
  category,
  backUrl,
  isDraft = false,
  submitLabel,
  discardAction,
  initialLock,
  lockId,
  onSale = 0,
}: CategoryFormProps) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const profileFields = india ? CATEGORY_PROFILE_FIELDS : CATEGORY_PROFILE_FIELDS.filter(f => !INDIA_FIELDS.has(f.key))
  const tc = useTranslations('common')
  const isSubcat = !!category?.parent_category_id
  const isCurrentlyInherited = isSubcat && category?.return_allowed == null

  const parentCat = isSubcat ? (categories.find(c => c.id === category.parent_category_id) ?? null) : null

  const [isSubmitting, setIsSubmitting] = useState(false)
  const toast = useActionToast()
  const [selectedIcon, setSelectedIcon] = useState<string>(
    category?.icon_name || resolveIconByName(category?.name || '')
  )
  const [iconSearch, setIconSearch] = useState('')
  const [showPicker, setShowPicker] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [isActive, setIsActive] = useState<boolean>(category?.is_active ?? true)
  const [overriding, setOverriding] = useState(!isCurrentlyInherited)
  const [categoryName, setCategoryName] = useState<string>(category?.name || '')
  const [description, setDescription] = useState<string>(category?.description || '')
  const [imageUrl, setImageUrl] = useState<string>(category?.image_url || '')
  const [heroMobile, setHeroMobile] = useState<string>(category?.hero_image_mobile || '')
  const [heroDesktop, setHeroDesktop] = useState<string>(category?.hero_image_desktop || '')
  const [returnAllowed, setReturnAllowed] = useState<boolean>(
    category?.return_allowed ?? parentCat?.return_allowed ?? true
  )
  const [returnDays, setReturnDays] = useState<number>(
    category?.return_window_days ?? parentCat?.return_window_days ?? 7
  )
  const [replacementAllowed, setReplacementAllowed] = useState<boolean>(
    category?.replacement_allowed ?? parentCat?.replacement_allowed ?? true
  )
  const [replacementDays, setReplacementDays] = useState<number>(
    category?.replacement_window_days ?? parentCat?.replacement_window_days ?? 7
  )
  const nameRef = useRef<HTMLInputElement>(null)
  const confirmOffSale = useOffSaleConfirm()
  const lockKey = lockId ?? category?.id ?? null
  const lock = useDraftLock({ resourceType: 'category', resourceId: lockKey, initial: initialLock })
  const edit = useEditSession({ resourceType: 'category', resourceId: lockKey, lock })

  const parentChoices = useMemo(() => parentOptions(categories, category?.id), [categories, category?.id])

  const filteredIcons = useMemo(
    () => ICON_OPTIONS.filter(n => n.toLowerCase().includes(iconSearch.toLowerCase())),
    [iconSearch]
  )

  async function handleGenerate() {
    const name = nameRef.current?.value?.trim()
    if (!name) return
    setGenerating(true)
    try {
      const res = await fetch('/api/admin/categories/suggest-icon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const data = (await res.json()) as { iconName?: string }
      if (data.iconName) setSelectedIcon(data.iconName)
    } finally {
      setGenerating(false)
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = submittedData(e)
    if (!isActive && data.get('intent') !== 'draft' && !(await confirmOffSale(categoryName, onSale))) return
    setIsSubmitting(true)
    try {
      await action(data)
    } catch (err: any) {
      if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err
      toast.error(t('categoryForm.errors.saveFailed'))
      setIsSubmitting(false)
    }
  }

  async function handleCancel() {
    await edit.cancel()
    if (typeof window !== 'undefined') {
      window.location.href = ap(category?.id ? `/admin/categories/${category.id}` : '/admin/categories')
    }
  }

  async function handleDiscard() {
    if (!discardAction) return
    const fd = new FormData()
    fd.set('intent', 'discard')
    await discardAction(fd)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-md:space-y-4">
      {backUrl && <input type="hidden" name="_back" value={backUrl} />}
      <DraftLockBanner lock={lock} scope="categories:write" />
      <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
        <FormSection title={t('categoryForm.sections.category.title')} description={t('categoryForm.sections.category.description')}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="name" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.name')}
              </label>
              <input
                ref={nameRef}
                type="text"
                id="name"
                name="name"
                required
                value={categoryName}
                onChange={e => setCategoryName(e.target.value)}
                className={`${fieldInputCls}`}
                placeholder={t('categoryForm.placeholders.name')}
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('categoryForm.fields.icon')}</label>

              <input type="hidden" name="icon_name" value={selectedIcon} />

              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-lg bg-accent-500/10 flex items-center justify-center border-2 border-accent-500/40 shrink-0">
                  <IconPreview name={selectedIcon} className="w-7 h-7 text-accent-500" />
                </div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  <p className="text-sm font-semibold text-foreground">{selectedIcon}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <RequireAi scope="categories:write">
                      <button
                        type="button"
                        onClick={handleGenerate}
                        disabled={generating}
                        className="control-sm bg-accent-500 hover:bg-accent-600 text-white font-medium disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {generating ? (
                          <>
                            <Icons.Loader2 className="w-3 h-3 animate-spin" />
                            {t('categoryForm.icon.generating')}
                          </>
                        ) : (
                          <>
                            <Icons.Sparkles className="w-3 h-3" />
                            {t('categoryForm.icon.generate')}
                          </>
                        )}
                      </button>
                    </RequireAi>
                    <button
                      type="button"
                      onClick={() => setShowPicker(v => !v)}
                      className="control-sm border border-border-secondary text-foreground-secondary hover:bg-surface-secondary font-medium"
                    >
                      <Icons.Grid2x2 className="w-3 h-3" />
                      {showPicker ? tc('actions.close') : t('categoryForm.icon.browse')}
                    </button>
                  </div>
                </div>
              </div>

              {showPicker && (
                <div className="mt-3 border border-border-secondary rounded-lg bg-surface p-3">
                  <input
                    type="text"
                    placeholder={t('categoryForm.icon.search')}
                    value={iconSearch}
                    onChange={e => setIconSearch(e.target.value)}
                    className={`${fieldInputCls} mb-3`}
                  />
                  <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-1.5 max-h-52 overflow-y-auto">
                    {filteredIcons.map(name => (
                      <button
                        key={name}
                        type="button"
                        title={name}
                        aria-label={name}
                        onClick={() => {
                          setSelectedIcon(name)
                          setShowPicker(false)
                          setIconSearch('')
                        }}
                        className={`p-2 rounded-md flex items-center justify-center transition-colors ${
                          selectedIcon === name
                            ? 'bg-accent-500 text-white'
                            : 'hover:bg-surface-secondary text-foreground-muted hover:text-foreground'
                        }`}
                      >
                        <IconPreview name={name} className="w-5 h-5" />
                      </button>
                    ))}
                    {filteredIcons.length === 0 && (
                      <p className="col-span-12 text-xs text-foreground-muted text-center py-4">{t('categoryForm.icon.noMatch')}</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('categoryForm.fields.image')}</label>
              <ImageUrlInput
                name="image_url"
                value={imageUrl}
                onChange={setImageUrl}
                className={fieldInputCls}
                placeholder={t('categoryForm.placeholders.imageUrl')}
                ai={{
                  feature: 'category_image',
                  size: ['square', 'portrait', 'landscape'],
                  defaultPrompt: categoryName
                    ? `${categoryName} products arranged neatly, soft studio light, plain light backdrop, no text`
                    : undefined,
                  usageRef: category?.id,
                }}
              />
              <p className="text-xs text-foreground-muted mt-1">
                {t('categoryForm.hints.image')}
              </p>
            </div>

            <div>
              <label htmlFor="parent_id" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.parent')}
              </label>
              <AdminSelect
                id="parent_id"
                name="parent_id"
                defaultValue={category?.parent_category_id || ''}
                hint={t('categoryForm.hints.parent')}
                placeholder={t('categoryForm.placeholders.noParent')}
                options={[{ value: '', label: t('categoryForm.placeholders.noParent') }, ...parentChoices]}
              />
            </div>

            <div>
              <label htmlFor="display_order" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.displayOrder')}
              </label>
              <input
                type="number"
                id="display_order"
                name="display_order"
                required
                min="0"
                defaultValue={category?.display_order || 0}
                className={`${fieldInputCls}`}
                placeholder="0"
              />
              <p className="text-xs text-foreground-muted mt-1">{t('categoryForm.hints.displayOrder')}</p>
            </div>

            <div>
              <label htmlFor="sku_prefix" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.skuPrefix')}
              </label>
              <input
                type="text"
                id="sku_prefix"
                name="sku_prefix"
                maxLength={10}
                defaultValue={category?.sku_prefix || ''}
                className={`${fieldInputCls} uppercase`}
                placeholder={t('categoryForm.placeholders.skuPrefix')}
              />
              <p className="text-xs text-foreground-muted mt-1">
                {t('categoryForm.hints.skuPrefix')}
              </p>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="google_product_category"
                className="mb-1.5 block text-xs font-medium text-foreground-secondary"
              >
                {t('categoryForm.fields.googleCategory')}
              </label>
              <GoogleTaxonomyPicker
                name="google_product_category"
                defaultValue={category?.google_product_category}
                categoryName={categoryName}
                description={description}
              />
              <p className="text-xs text-foreground-muted mt-1">
                {t.rich('categoryForm.hints.googleCategory', {
                  a: chunks => (
                    <a
                      href="https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent-500 underline"
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </p>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.description')}
              </label>
              <AIEnrichButton
                fieldLabel="Description"
                value={description}
                onChange={setDescription}
                scope="categories:write"
                context={`Category: ${categoryName}`}
                multiline
              >
                <textarea
                  id="description"
                  name="description"
                  rows={3}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className={`${fieldInputCls} py-2 pe-8`}
                  placeholder={t('categoryForm.placeholders.description')}
                />
              </AIEnrichButton>
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center">
                <input type="hidden" name="is_active" value={isActive ? 'true' : ''} />
                <Toggle id="is_active" checked={isActive} onChange={setIsActive} label={tc('status.active')} />
              </div>
            </div>
          </div>
        </FormSection>

        <FormSection title={t('categoryForm.sections.banner.title')} description={t('categoryForm.sections.banner.description')}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('categoryForm.fields.bannerDesktop')}</label>
              <ImageUrlInput
                name="hero_image_desktop"
                value={heroDesktop}
                onChange={setHeroDesktop}
                className={fieldInputCls}
                placeholder={t('categoryForm.placeholders.imageUrl')}
              />
              <p className="text-xs text-foreground-muted mt-1">{t('categoryForm.hints.bannerDesktop')}</p>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('categoryForm.fields.bannerMobile')}</label>
              <ImageUrlInput
                name="hero_image_mobile"
                value={heroMobile}
                onChange={setHeroMobile}
                className={fieldInputCls}
                placeholder={t('categoryForm.placeholders.imageUrl')}
              />
              <p className="text-xs text-foreground-muted mt-1">{t('categoryForm.hints.bannerMobile')}</p>
            </div>
            <div>
              <label htmlFor="reorder_interval_days" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('categoryForm.fields.reorderDays')}
              </label>
              <input
                type="number"
                id="reorder_interval_days"
                name="reorder_interval_days"
                min="1"
                max="365"
                defaultValue={category?.reorder_interval_days ?? ''}
                className={fieldInputCls}
                placeholder={isSubcat ? t('categoryForm.placeholders.sameAsParent') : t('categoryForm.placeholders.noReminder')}
              />
              <p className="text-xs text-foreground-muted mt-1">
                {isSubcat ? t('categoryForm.hints.reorderSubcategory') : t('categoryForm.hints.reorderMain')}
              </p>
            </div>
          </div>
        </FormSection>

        <FormSection title={t('categoryForm.sections.returns.title')} description={t('categoryForm.sections.returns.description')}>

          <input type="hidden" name="policy_override" value={overriding ? 'true' : 'false'} />

          {isSubcat && !overriding ? (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-sm bg-surface-secondary border border-border-secondary text-foreground-secondary px-3 py-1.5 rounded-full">
                <svg className="w-3.5 h-3.5 text-accent-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                {parentCat?.name != null
                  ? t('categories.policy.inheritedFromName', { name: parentCat.name })
                  : t('categoryForm.policy.inheritedFromParentCategory')}
                {' — '}
                {(parentCat?.return_allowed ?? true)
                  ? t('categories.policy.returnsShort', { days: parentCat?.return_window_days ?? 7 })
                  : t('categories.policy.noReturns')}
                {' · '}
                {(parentCat?.replacement_allowed ?? true)
                  ? t('categories.policy.replacementShort', { days: parentCat?.replacement_window_days ?? 7 })
                  : t('categories.policy.noReplacement')}
              </span>
              <button
                type="button"
                onClick={() => setOverriding(true)}
                className="text-sm text-accent-500 hover:text-accent-600 font-medium underline underline-offset-2"
              >
                {t('categoryForm.policy.override')}
              </button>
            </div>
          ) : (
            <>
              {isSubcat && (
                <button
                  type="button"
                  onClick={() => setOverriding(false)}
                  className="text-xs text-foreground-muted hover:text-foreground underline underline-offset-2 mb-4 block"
                >
                  {t('categoryForm.policy.reset')}
                </button>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-md:gap-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <input type="hidden" name="return_allowed" value={returnAllowed ? 'true' : 'false'} />
                    <Toggle
                      id="return_allowed"
                      checked={returnAllowed}
                      onChange={setReturnAllowed}
                      label={t('categoryForm.fields.returnsAllowed')}
                    />
                  </div>
                  {returnAllowed && (
                    <div>
                      <label
                        htmlFor="return_window_days"
                        className="mb-1.5 block text-xs font-medium text-foreground-secondary"
                      >
                        {t('categoryForm.fields.returnDays')}
                      </label>
                      <input
                        type="number"
                        id="return_window_days"
                        name="return_window_days"
                        min={1}
                        max={90}
                        value={returnDays}
                        onChange={e => setReturnDays(Math.max(1, parseInt(e.target.value) || 1))}
                        className={`${fieldInputCls}`}
                      />
                    </div>
                  )}
                </div>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <input type="hidden" name="replacement_allowed" value={replacementAllowed ? 'true' : 'false'} />
                    <Toggle
                      id="replacement_allowed"
                      checked={replacementAllowed}
                      onChange={setReplacementAllowed}
                      label={t('categoryForm.fields.replacementAllowed')}
                    />
                  </div>
                  {replacementAllowed && (
                    <div>
                      <label
                        htmlFor="replacement_window_days"
                        className="mb-1.5 block text-xs font-medium text-foreground-secondary"
                      >
                        {t('categoryForm.fields.replacementDays')}
                      </label>
                      <input
                        type="number"
                        id="replacement_window_days"
                        name="replacement_window_days"
                        min={1}
                        max={90}
                        value={replacementDays}
                        onChange={e => setReplacementDays(Math.max(1, parseInt(e.target.value) || 1))}
                        className={`${fieldInputCls}`}
                      />
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </FormSection>

        {CATEGORY_SECTIONS.map(s => (
          // i18n-keys: admin.commerce.categoryForm.profile.*
          <FormSection
            key={s.id}
            title={t(`categoryForm.profile.${s.key}.title`)}
            description={india ? t(`categoryForm.profile.${s.key}.description`) : s.key === 'tax' ? t('categoryForm.abroad.tax') : s.key === 'fulfilment' ? t('categoryForm.abroad.fulfilment') : t(`categoryForm.profile.${s.key}.description`)}
            collapsible
          >
            <EntityProfileFields specs={profileFields} section={s.id} values={category} />
          </FormSection>
        ))}

        {category?.id && (
          <FormSection title={t('categoryForm.sections.faqs.title')} description={t('categoryForm.sections.faqs.description')} collapsible>
            <CategoryFaqEditor categoryId={category.id} categoryName={categoryName} disabled={lock.readOnly} />
          </FormSection>
        )}
      </LockedFieldset>

      {/* Form Actions — shared editor bottom bar. See infra/docs/plans/EDITOR_SESSION_SEMANTICS.md. */}
      <FormFooter
        sticky
        lock={lock}
        discard={isDraft && discardAction ? handleDiscard : undefined}
        cancel={edit.sessionId ? handleCancel : undefined}
        cancelHref={edit.sessionId ? undefined : ap('/admin/categories')}
      >
        {isDraft ? (
          <RequireWrite scope="categories:write">
            <FormButton variant="secondary" name="intent" value="draft" disabled={isSubmitting}>
              {isSubmitting ? t('categoryForm.actions.saving') : t('categoryForm.actions.saveDraft')}
            </FormButton>
            <FormButton name="intent" value="publish" disabled={isSubmitting}>
              {isSubmitting ? t('categoryForm.actions.publishing') : t('categoryForm.actions.updatePublish')}
            </FormButton>
          </RequireWrite>
        ) : (
          <RequireWrite scope="categories:write">
            <FormButton disabled={isSubmitting}>
              {isSubmitting ? t('categoryForm.actions.saving') : submitLabel || (category ? t('categoryForm.actions.update') : t('categoryForm.actions.create'))}
            </FormButton>
          </RequireWrite>
        )}
      </FormFooter>
    </form>
  )
}
