'use client'

import { useState, useMemo, useRef } from 'react'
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
import { RequireWrite, RequireAi } from '@/contexts/AdminScopesContext'
import { useEditSession } from '@/hooks/useEditSession'
import { DraftLockBanner, FormButton, FormFooter, FormSection, LockedFieldset, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { useDraftLock } from '@/hooks/useDraftLock'
import type { DraftLockState } from '@/lib/client/draft-lock-client'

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

const CATEGORY_SECTIONS: Array<{ title: string; description: string }> = [
  { title: 'Display', description: 'Menu label, tagline, where the category appears and how its listing opens.' },
  { title: 'SEO', description: 'Category page title, description, buying guide and product title template.' },
  { title: 'Tax', description: 'HSN, GST and unit defaults new products start with; invoices fall back to them.' },
  { title: 'Fulfilment', description: 'Handling, shipping and COD defaults for new products.' },
]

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
}: CategoryFormProps) {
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
    setIsSubmitting(true)
    try {
      const formData = new FormData(e.currentTarget)
      await action(formData)
    } catch (err: any) {
      if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err
      toast.error('Failed to save category. Please try again.')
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
    <form onSubmit={handleSubmit} className="space-y-5">
      {backUrl && <input type="hidden" name="_back" value={backUrl} />}
      <DraftLockBanner lock={lock} scope="categories:write" />
      <LockedFieldset readOnly={lock.readOnly} className="space-y-5">
        <FormSection title="Category" description="Name, icon, parent, ordering and description.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="name" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                Category Name *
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
                placeholder="Enter category name"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">Category Icon</label>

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
                            Generating…
                          </>
                        ) : (
                          <>
                            <Icons.Sparkles className="w-3 h-3" />
                            Generate with AI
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
                      {showPicker ? 'Close' : 'Browse'}
                    </button>
                  </div>
                </div>
              </div>

              {showPicker && (
                <div className="mt-3 border border-border-secondary rounded-lg bg-surface p-3">
                  <input
                    type="text"
                    placeholder="Search icons…"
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
                      <p className="col-span-12 text-xs text-foreground-muted text-center py-4">No icons match</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">Category image</label>
              <ImageUrlInput
                name="image_url"
                value={imageUrl}
                onChange={setImageUrl}
                className={fieldInputCls}
                placeholder="https://… or upload"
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
                Shown on category cards. Leave empty to use the category&apos;s top product photo.
              </p>
            </div>

            <div>
              <label htmlFor="parent_id" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                Parent Category
              </label>
              <AdminSelect
                id="parent_id"
                name="parent_id"
                defaultValue={category?.parent_category_id || ''}
                hint="Leave empty to create a main category. Any category can be the parent, at any depth."
                placeholder="None (Main Category)"
                options={[{ value: '', label: 'None (Main Category)' }, ...parentChoices]}
              />
            </div>

            <div>
              <label htmlFor="display_order" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                Display Order *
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
              <p className="text-xs text-foreground-muted mt-1">Lower numbers appear first</p>
            </div>

            <div>
              <label htmlFor="sku_prefix" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                SKU Prefix
              </label>
              <input
                type="text"
                id="sku_prefix"
                name="sku_prefix"
                maxLength={10}
                defaultValue={category?.sku_prefix || ''}
                className={`${fieldInputCls} uppercase`}
                placeholder="e.g. BOLT, NUT, WSH"
              />
              <p className="text-xs text-foreground-muted mt-1">
                Used for auto-generating product SKUs (e.g. BOLT-001). If empty, first 3 letters of name are used.
              </p>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="google_product_category"
                className="mb-1.5 block text-xs font-medium text-foreground-secondary"
              >
                Google Product Category
              </label>
              <GoogleTaxonomyPicker
                name="google_product_category"
                defaultValue={category?.google_product_category}
                categoryName={categoryName}
                description={description}
              />
              <p className="text-xs text-foreground-muted mt-1">
                Used by Merchant Center. Left blank, it is matched automatically from the name when you save.{' '}
                <a
                  href="https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-500 underline"
                >
                  Google Product Taxonomy
                </a>
              </p>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                Description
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
                  className={`${fieldInputCls} py-2 pr-8`}
                  placeholder="Enter category description"
                />
              </AIEnrichButton>
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center">
                <input type="hidden" name="is_active" value={isActive ? 'true' : ''} />
                <Toggle id="is_active" checked={isActive} onChange={setIsActive} label="Active" />
              </div>
            </div>
          </div>
        </FormSection>

        <FormSection title="Banner & reminders" description="Banner on the category page, and when to remind customers to reorder.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">Banner (desktop)</label>
              <ImageUrlInput
                name="hero_image_desktop"
                value={heroDesktop}
                onChange={setHeroDesktop}
                className={fieldInputCls}
                placeholder="https://… or upload"
              />
              <p className="text-xs text-foreground-muted mt-1">Wide image across the top of the category page.</p>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">Banner (mobile)</label>
              <ImageUrlInput
                name="hero_image_mobile"
                value={heroMobile}
                onChange={setHeroMobile}
                className={fieldInputCls}
                placeholder="https://… or upload"
              />
              <p className="text-xs text-foreground-muted mt-1">Leave empty to use the desktop banner on phones.</p>
            </div>
            <div>
              <label htmlFor="reorder_interval_days" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                Reorder reminder (days)
              </label>
              <input
                type="number"
                id="reorder_interval_days"
                name="reorder_interval_days"
                min="1"
                max="365"
                defaultValue={category?.reorder_interval_days ?? ''}
                className={fieldInputCls}
                placeholder={isSubcat ? 'Same as parent' : 'No reminder'}
              />
              <p className="text-xs text-foreground-muted mt-1">
                Days after delivery to remind a customer to buy again. Leave empty to {isSubcat ? 'use the parent’s value' : 'send none'}.
              </p>
            </div>
          </div>
        </FormSection>

        <FormSection title="Return & Replacement Policy" description="Category policy is the default. Brand policy can override per product.">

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
                Inherited from {parentCat?.name ?? 'parent category'}
                {' — '}
                {(parentCat?.return_allowed ?? true) ? `Returns ${parentCat?.return_window_days ?? 7}d` : 'No returns'}
                {' · '}
                {(parentCat?.replacement_allowed ?? true)
                  ? `Replacement ${parentCat?.replacement_window_days ?? 7}d`
                  : 'No replacement'}
              </span>
              <button
                type="button"
                onClick={() => setOverriding(true)}
                className="text-sm text-accent-500 hover:text-accent-600 font-medium underline underline-offset-2"
              >
                Override for this subcategory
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
                  Reset to inherited (use parent policy)
                </button>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <input type="hidden" name="return_allowed" value={returnAllowed ? 'true' : 'false'} />
                    <Toggle
                      id="return_allowed"
                      checked={returnAllowed}
                      onChange={setReturnAllowed}
                      label="Returns Allowed"
                    />
                  </div>
                  {returnAllowed && (
                    <div>
                      <label
                        htmlFor="return_window_days"
                        className="mb-1.5 block text-xs font-medium text-foreground-secondary"
                      >
                        Return window (days)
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
                      label="Replacement Allowed"
                    />
                  </div>
                  {replacementAllowed && (
                    <div>
                      <label
                        htmlFor="replacement_window_days"
                        className="mb-1.5 block text-xs font-medium text-foreground-secondary"
                      >
                        Replacement window (days)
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
          <FormSection key={s.title} title={s.title} description={s.description} collapsible>
            <EntityProfileFields specs={CATEGORY_PROFILE_FIELDS} section={s.title} values={category} />
          </FormSection>
        ))}

        {category?.id && (
          <FormSection title="FAQs" description="Shown on the category page and in its FAQPage schema. Saved on their own, not with the draft." collapsible>
            <CategoryFaqEditor categoryId={category.id} disabled={lock.readOnly} />
          </FormSection>
        )}
      </LockedFieldset>

      {/* Form Actions — shared editor bottom bar. See docs/plans/EDITOR_SESSION_SEMANTICS.md. */}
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
              {isSubmitting ? 'Saving…' : 'Save as Draft'}
            </FormButton>
            <FormButton name="intent" value="publish" disabled={isSubmitting}>
              {isSubmitting ? 'Publishing…' : 'Update & Publish'}
            </FormButton>
          </RequireWrite>
        ) : (
          <RequireWrite scope="categories:write">
            <FormButton disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : submitLabel || (category ? 'Update Category' : 'Create Category')}
            </FormButton>
          </RequireWrite>
        )}
      </FormFooter>
    </form>
  )
}
