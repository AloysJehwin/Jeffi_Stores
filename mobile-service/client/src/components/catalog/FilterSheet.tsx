import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { ArrowUpDown, ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { money, moneySign } from '../../lib/format'
import { Button, Caption, Checkbox, Chip, ChipGroup, IconButton, ModalSheet, Radio, Subheading, Text, TextButton, TextField, cn, type IconComponent } from '../../ui'
import { PRODUCT_SORTS, activeFilterCount, filterOn, humanizeLabel, productSortKey, sortLabel, splitList, type ListingParams, type ProductSortId } from './listing'
import type { ListingFacetValue as FacetValue, ListingFacets as FilterFacets } from '../../api/products'

type Category = { id: string; name: string; slug?: string; parent_category_id: string | null }
type Brand = { id: string; name: string; slug?: string }

// Mirror of controller-service components/visitor/MobileFilterSheet.tsx: the Filters button and its sheet.

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Subheading className="mb-2">{title}</Subheading>
      {children}
    </View>
  )
}

// A colour facet's dot as a Chip icon; one component per colour so it isn't remounted each render.
const swatches = new Map<string, IconComponent>()
function swatch(hex: string): IconComponent {
  let icon = swatches.get(hex)
  if (!icon) {
    icon = function Swatch({ size = 16 }) {
      return <View style={{ width: size - 4, height: size - 4, borderRadius: size, backgroundColor: hex }} className="border border-black/10 dark:border-white/20" />
    }
    swatches.set(hex, icon)
  }
  return icon
}

function CheckboxSection({ title, items, selected, onToggle }: { title: string; items: FacetValue[]; selected: string[]; onToggle: (v: string) => void }) {
  const [showAll, setShowAll] = useState(false)
  const tr = useTranslations('mobile.filters')
  if (items.length === 0) return null
  const visible = showAll ? items : items.slice(0, 6)
  return (
    <Group title={title}>
      {visible.map(item => (
        <Checkbox
          key={item.value}
          checked={selected.includes(item.value)}
          onChange={() => onToggle(item.value)}
          label={item.count != null ? `${item.value} (${item.count})` : item.value}
        />
      ))}
      {items.length > 6 ? <TextButton label={showAll ? tr('showLess') : tr('more', { count: items.length - 6 })} onPress={() => setShowAll(v => !v)} /> : null}
    </Group>
  )
}

/** The control bar's Filters button with its active-filter count. */
export function FiltersButton({ params, onPress }: { params: ListingParams; onPress: () => void }) {
  const count = activeFilterCount(params)
  const tr = useTranslations('mobile.filters')
  return <Chip label={tr('title')} icon={SlidersHorizontal} selected={count > 0} meta={count > 0 ? count : undefined} onPress={onPress} />
}

/** A Sort chip showing the current choice; opens a SortSheet. */
export function SortButton({ value, onPress }: { value: ProductSortId; onPress: () => void }) {
  const tr = useTranslations('mobile.filters')
  const opt = PRODUCT_SORTS.find(o => o.id === value)
  const label = opt ? sortLabel(opt) : tr('sort')
  return <Chip label={value === 'featured' ? tr('sort') : label} icon={ArrowUpDown} selected={value !== 'featured'} onPress={onPress} />
}

// A null label is "Under 500"; the ranges read the same in every language, after the store's currency sign.
const PRICE_PRESETS: { label: ((sign: string) => string) | null; min: string; max: string }[] = [
  { label: null, min: '', max: '500' },
  { label: c => `${c}500–${c}2k`, min: '500', max: '2000' },
  { label: c => `${c}2k–${c}10k`, min: '2000', max: '10000' },
  { label: c => `${c}10k+`, min: '10000', max: '' },
]

type Pending = {
  categories: string[]
  brands: string[]
  sort: ProductSortId
  /** Untouched, the URL's sort stays as is (group-by-category, a table column sort). */
  sortTouched: boolean
  minPrice: string
  maxPrice: string
  inStock: boolean
  onSale: boolean
  offer: string
  minRating: string
  colors: string[]
  grades: string[]
  materials: string[]
  finishes: string[]
  compliances: string[]
  origins: string[]
  variantType: string
  variantValue: string
  specKey: string
  specValue: string
}

function fromParams(p: ListingParams): Pending {
  return {
    categories: splitList(p.category),
    brands: splitList(p.brand),
    sort: productSortKey(p.sort, p.dir ?? p.order),
    sortTouched: false,
    minPrice: p.minPrice ?? '',
    maxPrice: p.maxPrice ?? '',
    inStock: filterOn(p.inStock),
    onSale: filterOn(p.onSale),
    offer: p.offer ?? '',
    minRating: p.minRating ?? '',
    colors: splitList(p.color),
    grades: splitList(p.grade),
    materials: splitList(p.material),
    finishes: splitList(p.finish),
    compliances: splitList(p.compliance),
    origins: splitList(p.origin),
    variantType: p.variantType ?? '',
    variantValue: p.variantValue ?? '',
    specKey: p.specKey ?? '',
    specValue: p.specValue ?? '',
  }
}

function toParams(s: Pending, orig: ListingParams): ListingParams {
  const out: ListingParams = {}
  const join = (v: string[]) => (v.length ? v.join(',') : undefined)
  out.category = join(s.categories)
  out.brand = join(s.brands)
  Object.assign(out, s.sortTouched ? sortParams(s.sort) : { sort: orig.sort, dir: orig.dir, order: orig.order })
  out.minPrice = s.minPrice || undefined
  out.maxPrice = s.maxPrice || undefined
  out.inStock = s.inStock ? '1' : undefined
  out.onSale = s.onSale ? '1' : undefined
  out.offer = s.offer || undefined
  out.minRating = s.minRating || undefined
  out.color = join(s.colors)
  out.grade = join(s.grades)
  out.material = join(s.materials)
  out.finish = join(s.finishes)
  out.compliance = join(s.compliances)
  out.origin = join(s.origins)
  out.variantType = s.variantType || undefined
  out.variantValue = s.variantValue || undefined
  if (s.specKey && s.specValue) {
    out.specKey = s.specKey
    out.specValue = s.specValue
  }
  if (orig.search) out.search = orig.search
  return out
}

const EMPTY: Pending = { ...fromParams({}), sortTouched: true }

/** ?sort / ?dir for a sort choice; `order` is always cleared (legacy alias). */
export function sortParams(id: ProductSortId): Pick<ListingParams, 'sort' | 'dir' | 'order'> {
  const opt = PRODUCT_SORTS.find(o => o.id === id)
  return { sort: opt?.sort, dir: opt?.dir, order: undefined }
}

function SortOptions({ value, onSelect }: { value: string; onSelect: (id: ProductSortId) => void }) {
  return (
    <View>
      {PRODUCT_SORTS.map(opt => (
        <Radio key={opt.id} selected={value === opt.id} label={sortLabel(opt)} onSelect={() => onSelect(opt.id)} />
      ))}
    </View>
  )
}

/** Sort only, for listings without the facet filters (category and brand screens). */
export function SortSheet({
  open,
  onClose,
  value,
  onApply,
}: {
  open: boolean
  onClose: () => void
  value: ProductSortId
  onApply: (id: ProductSortId) => void
}) {
  const [pending, setPending] = useState<ProductSortId>(value)
  const tr = useTranslations('mobile.filters')
  useEffect(() => {
    if (open) setPending(value)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={tr('sortBy')}
      footer={
        <Button
          label={tr('apply')}
          onPress={() => {
            onApply(pending)
            onClose()
          }}
        />
      }
    >
      <SortOptions value={pending} onSelect={setPending} />
    </ModalSheet>
  )
}

export default function FilterSheet({
  open,
  onClose,
  params,
  categories,
  brands,
  facets,
  offers,
  onApply,
  sortable = true,
}: {
  open: boolean
  onClose: () => void
  params: ListingParams
  /** False in table views, which sort by their column titles. */
  sortable?: boolean
  categories: Category[]
  brands: Brand[]
  facets: FilterFacets
  offers: { slug: string; title: string }[]
  onApply: (next: ListingParams) => void
}) {
  const [tab, setTab] = useState<'filters' | 'sort'>('filters')
  const tr = useTranslations('mobile.filters')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [s, setS] = useState<Pending>(() => fromParams(params))
  const set = <K extends keyof Pending>(k: K, v: Pending[K]) => setS(prev => ({ ...prev, [k]: v }))
  const toggle = (k: 'categories' | 'brands' | 'colors' | 'grades' | 'materials' | 'finishes' | 'compliances' | 'origins', v: string) =>
    setS(prev => ({ ...prev, [k]: prev[k].includes(v) ? prev[k].filter(x => x !== v) : [...prev[k], v] }))

  // Reset the pending state to the URL each time the sheet opens.
  useEffect(() => {
    if (open) {
      setTab('filters')
      setS(fromParams(params))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const count = activeFilterCount(params)
  const mainCats = categories.filter(c => !c.parent_category_id)
  const subCats = categories.filter(c => c.parent_category_id)
  const catSelected = (c: Category) => s.categories.includes(c.id) || (!!c.slug && s.categories.includes(c.slug))
  const toggleCat = (c: Category) =>
    setS(prev => {
      const on = prev.categories.includes(c.id) || (!!c.slug && prev.categories.includes(c.slug))
      return { ...prev, categories: on ? prev.categories.filter(x => x !== c.id && x !== c.slug) : [...prev.categories, c.id] }
    })
  const brandSelected = (b: Brand) => s.brands.includes(b.id) || (!!b.slug && s.brands.includes(b.slug))
  const toggleBrand = (b: Brand) =>
    setS(prev => {
      const on = prev.brands.includes(b.id) || (!!b.slug && prev.brands.includes(b.slug))
      return { ...prev, brands: on ? prev.brands.filter(x => x !== b.id && x !== b.slug) : [...prev.brands, b.id] }
    })

  const hasAnyPending =
    s.categories.length > 0 ||
    s.brands.length > 0 ||
    s.sort !== 'featured' ||
    !!s.minPrice ||
    !!s.maxPrice ||
    s.inStock ||
    s.onSale ||
    !!s.minRating ||
    s.grades.length > 0 ||
    s.materials.length > 0 ||
    s.finishes.length > 0 ||
    s.compliances.length > 0 ||
    s.origins.length > 0 ||
    !!s.variantType ||
    !!s.specKey

  const apply = () => {
    onApply(toParams(s, params))
    onClose()
  }

  const offerList = s.offer && !offers.some(o => o.slug === s.offer) ? [...offers, { slug: s.offer, title: s.offer }] : offers

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={tab === 'sort' ? tr('sortBy') : tr('title')}
      footer={
        <View className="flex-row gap-3">
          {hasAnyPending ? <Button label={tr('clearAll')} variant="secondary" onPress={() => setS(EMPTY)} className="flex-1" /> : null}
          <Button label={tr('applyFilters')} onPress={apply} className="flex-1" />
        </View>
      }
    >
      <ChipGroup className="mb-5">
        <Chip label={count > 0 ? tr('titleCount', { count }) : tr('title')} selected={tab === 'filters'} onPress={() => setTab('filters')} />
        {sortable ? <Chip label={tr('sort')} selected={tab === 'sort'} onPress={() => setTab('sort')} /> : null}
      </ChipGroup>

      {tab === 'filters' || !sortable ? (
        <View className="gap-6">
          <Group title={tr('priceRange')}>
            <ChipGroup className="mb-3">
              {PRICE_PRESETS.map(p => {
                const on = s.minPrice === p.min && s.maxPrice === p.max && (p.min !== '' || p.max !== '')
                return (
                  <Chip
                    key={`${p.min}-${p.max}`}
                    label={p.label ? p.label(moneySign()) : tr('priceUnder', { price: money(500, 'trim') })}
                    selected={on}
                    onPress={() => setS(prev => ({ ...prev, minPrice: on ? '' : p.min, maxPrice: on ? '' : p.max }))}
                  />
                )
              })}
            </ChipGroup>
            <View className="flex-row items-center gap-2">
              {(['minPrice', 'maxPrice'] as const).map((k, i) => (
                <View key={k} className="flex-1 flex-row items-center gap-2">
                  {i === 1 ? <Text className="text-sm text-foreground-muted">–</Text> : null}
                  <TextField
                    value={s[k]}
                    onChangeText={v => set(k, v.replace(/[^0-9.]/g, ''))}
                    placeholder={i === 0 ? tr('min') : tr('max')}
                    accessibilityLabel={i === 0 ? tr('minPrice') : tr('maxPrice')}
                    prefix={moneySign()}
                    keyboardType="numeric"
                    containerClassName="min-w-0 flex-1"
                  />
                </View>
              ))}
            </View>
          </Group>

          <Group title={tr('availability')}>
            <Checkbox checked={s.inStock} onChange={() => set('inStock', !s.inStock)} label={tr('inStockOnly', { count: facets.inStockCount })} />
            <Checkbox checked={s.onSale} onChange={() => set('onSale', !s.onSale)} label={tr('onSale', { count: facets.onSaleCount })} />
          </Group>

          {offerList.length > 0 ? (
            <Group title={tr('offers')}>
              {offerList.map(o => (
                <Checkbox key={o.slug} checked={s.offer === o.slug} onChange={() => set('offer', s.offer === o.slug ? '' : o.slug)} label={o.title} />
              ))}
            </Group>
          ) : null}

          {facets.hasRatings ? (
            <Group title={tr('rating')}>
              {(['4', '3'] as const).map(r => (
                <Radio
                  key={r}
                  selected={s.minRating === r}
                  label={tr('starsAndAbove', { stars: `${'★'.repeat(Number(r))}${'☆'.repeat(5 - Number(r))}` })}
                  onSelect={() => set('minRating', s.minRating === r ? '' : r)}
                />
              ))}
            </Group>
          ) : null}

          {facets.colors.length > 0 ? (
            <Group title={tr('color')}>
              <ChipGroup>
                {facets.colors.map(c => (
                  <Chip
                    key={c.value}
                    label={c.value}
                    icon={c.hex ? swatch(c.hex) : undefined}
                    selected={s.colors.includes(c.value)}
                    onPress={() => toggle('colors', c.value)}
                  />
                ))}
              </ChipGroup>
            </Group>
          ) : null}

          <CheckboxSection title={tr('grade')} items={facets.grades} selected={s.grades} onToggle={v => toggle('grades', v)} />
          <CheckboxSection title={tr('material')} items={facets.materials} selected={s.materials} onToggle={v => toggle('materials', v)} />
          <CheckboxSection title={tr('finish')} items={facets.finishes} selected={s.finishes} onToggle={v => toggle('finishes', v)} />
          <CheckboxSection title={tr('compliance')} items={facets.compliances} selected={s.compliances} onToggle={v => toggle('compliances', v)} />
          <CheckboxSection title={tr('origin')} items={facets.origins} selected={s.origins} onToggle={v => toggle('origins', v)} />

          {facets.variantTypes.length > 0 ? (
            <Group title={tr('variantType')}>
              <ChipGroup>
                {facets.variantTypes.map(vt => {
                  const on = s.variantType === vt.value
                  return (
                    <Chip
                      key={vt.value}
                      label={humanizeLabel(vt.value)}
                      meta={`(${vt.count})`}
                      selected={on}
                      onPress={() => setS(prev => ({ ...prev, variantType: on ? '' : vt.value, variantValue: on ? '' : prev.variantValue }))}
                    />
                  )
                })}
              </ChipGroup>
              {s.variantType && facets.variantValues.length > 0 ? (
                <ChipGroup className="mt-3">
                  {facets.variantValues.map(vv => {
                    const on = s.variantValue === vv.value
                    return <Chip key={vv.value} label={humanizeLabel(vv.value)} selected={on} onPress={() => set('variantValue', on ? '' : vv.value)} />
                  })}
                </ChipGroup>
              ) : null}
            </Group>
          ) : null}

          {facets.specFacets.length > 0 ? (
            <Group title={tr('specifications')}>
              {facets.specFacets.slice(0, 4).map(spec => (
                <View key={spec.key} className="mb-4">
                  <Caption className="mb-2">{humanizeLabel(spec.key)}</Caption>
                  <ChipGroup>
                    {spec.values.slice(0, 8).map(sv => {
                      const on = s.specKey === spec.key && s.specValue === sv.value
                      return (
                        <Chip
                          key={sv.value}
                          size="sm"
                          label={humanizeLabel(sv.value)}
                          meta={`(${sv.count})`}
                          selected={on}
                          onPress={() => setS(prev => ({ ...prev, specKey: on ? '' : spec.key, specValue: on ? '' : sv.value }))}
                        />
                      )
                    })}
                  </ChipGroup>
                </View>
              ))}
            </Group>
          ) : null}

          <Group title={tr('categories')}>
            <Checkbox checked={s.categories.length === 0} onChange={() => set('categories', [])} label={tr('allCategories')} />
            {mainCats.map(cat => {
              const subs = subCats.filter(sc => sc.parent_category_id === cat.id)
              const on = catSelected(cat)
              const childOn = subs.some(catSelected)
              const isOpen = !!expanded[cat.id]
              return (
                <View key={cat.id}>
                  <View className="flex-row items-center">
                    <Checkbox checked={on} onChange={() => toggleCat(cat)} className="flex-1">
                      <Text
                        className={cn(
                          'text-[15px] leading-[22px]',
                          childOn && !on ? 'font-semibold text-accent-700 dark:text-accent-300' : 'text-foreground',
                        )}
                      >
                        {cat.name}
                      </Text>
                    </Checkbox>
                    {subs.length > 0 ? (
                      <IconButton
                        icon={isOpen ? ChevronUp : ChevronDown}
                        label={isOpen ? tr('hideSubcategories', { name: cat.name }) : tr('showSubcategories', { name: cat.name })}
                        size="sm"
                        onPress={() => setExpanded(prev => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                      />
                    ) : null}
                  </View>
                  {subs.length > 0 && isOpen ? (
                    <View className="ml-8">
                      {subs.map(sub => (
                        <Checkbox key={sub.id} checked={catSelected(sub)} onChange={() => toggleCat(sub)} label={sub.name} />
                      ))}
                    </View>
                  ) : null}
                </View>
              )
            })}
          </Group>

          <Group title={tr('brands')}>
            <Checkbox checked={s.brands.length === 0} onChange={() => set('brands', [])} label={tr('allBrands')} />
            {brands.map(brand => (
              <Checkbox key={brand.id} checked={brandSelected(brand)} onChange={() => toggleBrand(brand)} label={brand.name} />
            ))}
          </Group>
        </View>
      ) : (
        <View>
          <SortOptions value={s.sort} onSelect={id => setS(prev => ({ ...prev, sort: id, sortTouched: true }))} />
        </View>
      )}
    </ModalSheet>
  )
}
