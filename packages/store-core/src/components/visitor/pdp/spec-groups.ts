import type { useTranslations } from 'next-intl'
import { humanizeLabel } from '@/lib/shared/format'
import { termId } from '@/lib/i18n/content/entities/catalog'
import {
  ALIASED_SPEC_KEYS,
  COLUMN_SPEC_ALIASES,
  readSpecifications,
  specValues,
  type AliasedColumn,
} from '@/lib/catalog/product-specs'

export type HandlingFlag = 'fragile' | 'hazardous' | 'flammable' | 'perishable'

export interface SpecRow {
  label: string
  value: string
  chips?: string[]
  copy?: boolean
}

export interface SpecGroup {
  id: string
  title: string
  rows: SpecRow[]
}

type SpecColumn =
  | AliasedColumn
  | HandlingFlag
  | 'sku'
  | 'mpn'
  | 'gtin'
  | 'barcode'
  | 'isbn'
  | 'gst_percentage'
  | 'dimensions'
  | 'net_weight_grams'
  | 'volume_ml'
  | 'is_digital'
  | 'license_type'
  | 'file_format'
  | 'platform_compatibility'
  | 'certifications'
  | 'warranty_months'
  | 'warranty_type'
  | 'country_of_origin'
  | 'shelf_life_days'
  | 'condition'
  | 'age_min'
  | 'age_max'
  | 'target_gender'
  | 'target_audience'
  | 'model_number'
  | 'series'
  | 'pack_size'
  | 'moq'
  | 'lead_time_days'
  | 'return_window_days'
  | 'replacement_policy'

export type SpecSource = Partial<Record<SpecColumn, string | number | boolean | string[] | null>> & {
  brands?: { name?: string | null } | null
  specifications?: unknown
  /** Spec names and values in the visitor's language, by termId (catalog-read.ts); the specifications stay raw. */
  term_labels?: Record<string, string> | null
}

/** A translator for `storefront.product.specs`. */
type SpecTranslator = ReturnType<typeof useTranslations>

const WARRANTY_TYPES: ReadonlySet<string> = new Set(['manufacturer', 'seller'])
const CONDITION_KEYS: ReadonlyMap<string, string> = new Map([
  ['refurbished', 'refurbished'],
  ['used', 'used'],
  ['open_box', 'openBox'],
])

const HANDLING_FLAGS: HandlingFlag[] = ['fragile', 'hazardous', 'flammable', 'perishable']

const INTERNAL_SPEC_KEYS: ReadonlySet<string> = new Set([
  'sku',
  'mrp',
  'price',
  'cost',
  'cost price',
  'selling price',
  'gst',
  'gst rate',
  'tax',
  'supplier',
  'category',
  'barcode',
  'ean',
  'asin',
  'stock',
  'inventory',
  'package type',
  'packing type',
  'packaging type',
  'package dimensions',
])

const text = (value: unknown): string => specValues(value).join(', ')

const list = (value: unknown): string[] => specValues(typeof value === 'string' ? value.split(',') : value)

function numeric(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function positive(value: unknown): number | null {
  const n = numeric(value)
  return n != null && n > 0 ? n : null
}

const trimmed = (n: number): string => String(Math.round(n * 100) / 100)

function metric(amount: number | null, unit: string, thousandUnit: string): string {
  if (amount == null) return ''
  return amount < 1000 ? `${trimmed(amount)} ${unit}` : `${trimmed(amount / 1000)} ${thousandUnit}`
}

function warranty(t: SpecTranslator, months: number | null, type: string): string {
  if (months == null) return ''
  const span = months % 12 === 0 ? t('years', { count: months / 12 }) : t('months', { count: months })
  if (!type) return span
  return t('withType', { span, type: WARRANTY_TYPES.has(type) ? t(`warrantyType.${type}`) : humanizeLabel(type) })
}

function shelfLife(t: SpecTranslator, days: number | null): string {
  if (days == null) return ''
  if (days % 365 === 0) return t('years', { count: days / 365 })
  if (days % 30 === 0) return t('months', { count: days / 30 })
  return t('days', { count: days })
}

const regionNames = new Map<string, Intl.DisplayNames>()

/** A country code's name in `locale`; other text as it is. */
export function countryName(code: string, locale: string): string {
  if (!/^[a-z]{2}$/i.test(code)) return code
  try {
    let names = regionNames.get(locale)
    if (!names) {
      names = new Intl.DisplayNames([locale], { type: 'region' })
      regionNames.set(locale, names)
    }
    return names.of(code.toUpperCase()) || code
  } catch {
    return code
  }
}

function conditionLabel(t: SpecTranslator, value: string): string {
  if (value.toLowerCase() === 'new') return ''
  const key = CONDITION_KEYS.get(value)
  return key ? t(`conditions.${key}`) : humanizeLabel(value)
}

function genderLabel(t: SpecTranslator, value: string): string {
  if (value.toLowerCase() === 'unisex') return ''
  return value === 'male' || value === 'female' ? t(`gender.${value}`) : humanizeLabel(value)
}

function ageRange(t: SpecTranslator, min: number | null, max: number | null): string {
  if (min != null && max != null) return min === max ? t('years', { count: min }) : t('ageRange', { min, max })
  if (min != null) return t('ageFrom', { min })
  return max != null ? t('ageUpTo', { max }) : ''
}

function dayCount(t: SpecTranslator, value: unknown): string {
  const count = positive(value)
  return count ? t('days', { count }) : ''
}

function row(label: string, value: string, extra: Omit<SpecRow, 'label' | 'value'> = {}): SpecRow | null {
  return value ? { label, value, ...extra } : null
}

function group(id: string, title: string, rows: (SpecRow | null)[]): SpecGroup | null {
  const kept = rows.filter((r): r is SpecRow => r !== null)
  return kept.length > 0 ? { id, title, rows: kept } : null
}

/** The customer-facing specifications of a product row, grouped; packaging, logistics and internal fields are left out. */
export function buildSpecGroups(
  product: SpecSource,
  t: SpecTranslator,
  locale = 'en'
): { handling: HandlingFlag[]; groups: SpecGroup[] } {
  const p = product
  const specs = readSpecifications(p.specifications)
  const byKey = new Map(specs.map(entry => [entry.key, entry]))
  const labels = p.term_labels ?? null
  const term = (...texts: string[]): string | undefined => (labels ? texts.map(x => labels[termId(x)]).find(Boolean) : undefined)
  const tl = (value: string): string => term(value) ?? value
  const aliased = (column: AliasedColumn): string[] =>
    specValues(COLUMN_SPEC_ALIASES[column].flatMap(key => byKey.get(key)?.values ?? [])).map(tl)
  const columnOrSpec = (column: AliasedColumn): string => text(p[column]) || aliased(column).join(', ')

  const partNumber = columnOrSpec('brand_part_number') || text(p.mpn)
  const mpn = text(p.mpn)
  const gst = numeric(p.gst_percentage)
  const origin = text(p.country_of_origin)
  const condition = text(p.condition)
  const gender = text(p.target_gender)
  const compliance = specValues([
    ...list(p.compliance_standard),
    ...aliased('compliance_standard').flatMap(value => value.split(',')),
  ])
  const certifications = list(p.certifications)

  const groups = [
    group('key-details', t('groups.keyDetails'), [
      row(t('labels.brand'), text(p.brands?.name)),
      row(t('labels.modelNumber'), text(p.model_number)),
      row(t('labels.series'), text(p.series)),
      row(t('labels.partNumber'), partNumber),
      row(t('labels.material'), columnOrSpec('material')),
      row(t('labels.grade'), columnOrSpec('grade')),
      row(t('labels.finish'), columnOrSpec('finish')),
      row(t('labels.color'), columnOrSpec('color')),
      row(t('labels.size'), columnOrSpec('size')),
      row(t('labels.dimensions'), text(p.dimensions) || (byKey.get('dimensions')?.values.join(', ') ?? '')),
      row(t('labels.netWeight'), metric(positive(p.net_weight_grams), 'g', 'kg')),
      row(t('labels.volume'), metric(positive(p.volume_ml), 'ml', 'L')),
      ...(p.is_digital === true
        ? [
            row(t('labels.license'), text(p.license_type)),
            row(t('labels.fileFormat'), text(p.file_format)),
            row(t('labels.worksWith'), list(p.platform_compatibility).join(', ')),
          ]
        : []),
    ]),
    group(
      'technical',
      t('groups.technical'),
      specs
        .filter(
          entry => !ALIASED_SPEC_KEYS.has(entry.key) && !INTERNAL_SPEC_KEYS.has(entry.key) && entry.key !== 'dimensions'
        )
        .map(entry => row(term(entry.label, entry.key) ?? entry.label, entry.values.map(tl).join(', ')))
    ),
    group('standards', t('groups.standards'), [
      row(t('labels.compliance'), compliance.join(', '), { chips: compliance }),
      row(t('labels.certifications'), certifications.join(', '), { chips: certifications }),
      row(t('labels.safetyRating'), columnOrSpec('safety_rating')),
    ]),
    group('warranty', t('groups.warrantyOrigin'), [
      row(t('labels.warranty'), warranty(t, positive(p.warranty_months), text(p.warranty_type))),
      row(t('labels.countryOfOrigin'), origin && countryName(origin, locale)),
      row(t('labels.shelfLife'), shelfLife(t, positive(p.shelf_life_days))),
      row(t('labels.condition'), conditionLabel(t, condition)),
      row(
        t('labels.suitableFor'),
        [ageRange(t, positive(p.age_min), positive(p.age_max)), genderLabel(t, gender), ...list(p.target_audience)]
          .filter(Boolean)
          .join(', ')
      ),
    ]),
    group('ordering', t('groups.ordering'), [
      row(t('labels.packSize'), text(p.pack_size)),
      row(t('labels.minOrder'), positive(p.moq) ? t('units', { count: String(positive(p.moq)) }) : ''),
      row(t('labels.leadTime'), dayCount(t, p.lead_time_days)),
      row(t('labels.returnWindow'), dayCount(t, p.return_window_days)),
      row(t('labels.replacementPolicy'), text(p.replacement_policy)),
    ]),
    group('codes', t('groups.codes'), [
      row('SKU', text(p.sku), { copy: true }),
      row('MPN', mpn.toLowerCase() === partNumber.toLowerCase() ? '' : mpn),
      row('GTIN / EAN', text(p.gtin) || text(p.barcode)),
      row('ISBN', text(p.isbn)),
      row(t('labels.hsnCode'), columnOrSpec('hsn_code')),
      row(t('labels.gstRate'), gst != null && gst >= 0 ? `${trimmed(gst)}%` : ''),
    ]),
  ].filter((g): g is SpecGroup => g !== null)

  return { handling: HANDLING_FLAGS.filter(flag => p[flag] === true), groups }
}
