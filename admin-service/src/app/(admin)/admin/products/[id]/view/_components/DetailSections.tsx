import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Badge, Field } from '@/components/admin/kit'
import ProductBarcodesCard from '@/components/admin/barcodes/ProductBarcodesCard'
import { CollapsibleCard, GroupList } from './CollapsibleCard'
import { FieldGrid, Row } from './fields'
import { SubscriptionDetails } from './SubscriptionDetails'
import { listOrNull, word } from './product-view'
import { ownerRibbon } from '@/lib/catalog/ribbon'
import { countryNameIn } from '@/lib/shared/address-formats'

const money = (f: Formatters, v: unknown) => (v != null ? f.money(Number(v)) : null)
const day = (f: Formatters, v: unknown) => (v ? f.date(v as string, { day: 'numeric', month: 'numeric', year: 'numeric' }) : null)
/** "2026-06", as the form stores the month of manufacture, in words. */
const month = (f: Formatters, v: string | null | undefined) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(v ?? '') ? f.date(`${v}-01`, { month: 'long', year: 'numeric' }) : v
const text = (v: unknown) => (v ? <span className="whitespace-pre-line">{String(v)}</span> : null)

function Description({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  if (!p.short_description && !p.description) return null
  return (
    <CollapsibleCard title={t('products.detail.description')}>
      <div className="space-y-3">
        {p.short_description && (
          <dl>
            <Field label={t('products.view.shortDescription')} value={text(p.short_description)} />
          </dl>
        )}
        {p.description && <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{p.description}</p>}
      </div>
    </CollapsibleCard>
  )
}

function Specifications({ specs }: { specs: Record<string, unknown> }) {
  const t = useTranslations('admin.commerce')
  return (
    <CollapsibleCard title={t('products.view.sections.specifications')}>
      <FieldGrid>
        {Object.entries(specs).map(([k, v]) => (
          <Field key={k} label={k} value={<>{String(v)}</>} mono />
        ))}
      </FieldGrid>
    </CollapsibleCard>
  )
}

// Category, brand and condition stand at the top of the page (ProductSummary).
function Details({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  return (
    <CollapsibleCard title={t('products.view.sections.details')}>
      <FieldGrid>
        {/* The GST rate and HSN code are India's. */}
        {india && <Row label="GST" value={p.gst_percentage != null ? `${Number(p.gst_percentage).toFixed(2)}%` : null} />}
        {india && <Row label={t('products.detail.hsnCode')} value={p.hsn_code} mono />}
        <Row label="MPN" value={p.mpn} mono />
        <Row label="GTIN" value={p.gtin} mono />
        <Row label={t('products.view.fields.barcode')} value={p.barcode} mono />
        <Row label="ISBN" value={p.isbn} mono />
        <Row label="ASIN" value={p.asin} mono />
        <Row label={t('products.view.fields.brandPartNo')} value={p.brand_part_number} mono />
        <Row label={t('products.view.fields.variantType')} value={p.variant_type} />
        <Row label={t('products.view.fields.subVariantType')} value={p.sub_variant_type} />
        <Row label={t('products.view.fields.grade')} value={p.grade} />
        <Row label={t('products.view.fields.slug')} value={p.slug} mono wide />
      </FieldGrid>
    </CollapsibleCard>
  )
}

const SHIPPING = ['weight', 'weight_grams', 'net_weight_grams', 'volume_ml', 'dimensions', 'length_cm', 'breadth_cm', 'height_cm', 'package_type', 'handling_days',
  'extra_delivery_days', 'shipping_class', 'volumetric_weight_grams', 'is_oversized', 'country_of_origin']

// The stock stands at the top of the page (ProductSummary).
function Shipping({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  if (!SHIPPING.some(k => p[k] != null && p[k] !== '' && p[k] !== false)) return null
  return (
    <CollapsibleCard title={t('products.view.overview.shipping')}>
      <FieldGrid>
        <Row label={t('products.view.fields.weight')} value={p.weight ? `${p.weight} kg` : null} />
        <Row label={t('products.view.fields.weightG')} value={p.weight_grams} />
        <Row label={t('products.view.fields.netWeightG')} value={p.net_weight_grams} />
        <Row label={t('products.view.fields.volumeMl')} value={p.volume_ml} />
        <Row label={t('products.view.fields.dimensions')} value={p.dimensions} />
        {(p.length_cm || p.breadth_cm || p.height_cm) && (
          <Field
            label="L × B × H"
            mono
            value={
              <>
                {p.length_cm} × {p.breadth_cm} × {p.height_cm} cm
              </>
            }
          />
        )}
        <Row label={t('products.view.fields.packageType')} value={word(t, 'packageTypes', p.package_type)} />
        <Row label={t('products.view.fields.handlingDays')} value={p.handling_days} />
        <Row label={t('products.view.fields.extraDeliveryDays')} value={p.extra_delivery_days} />
        <Row label={t('products.view.fields.shippingClass')} value={word(t, 'logistics', p.shipping_class)} />
        <Row label={t('products.view.fields.volumetricWeightG')} value={p.volumetric_weight_grams} />
        {p.is_oversized && <Row label={t('products.view.fields.oversized')} value={t('products.view.yes')} />}
        <Row label={t('products.view.fields.countryOfOrigin')} value={p.country_of_origin && countryNameIn(locale, p.country_of_origin)} />
      </FieldGrid>
    </CollapsibleCard>
  )
}

// The owner's ribbon as a line: Automatic, None, or the text and its colour.
function ribbonText(t: ReturnType<typeof useTranslations<'admin.commerce'>>, p: any) {
  const own = ownerRibbon(p)
  if (own === undefined) return t('productForm.ribbon.modes.auto')
  if (own === null) return t('productForm.ribbon.modes.none')
  return `${own.text} · ${t(`productForm.ribbon.tones.${own.tone}`)}`
}

// The price, MRP or list price, the price ex GST and the discount stand at the top of the page (ProductSummary).
function PricingFinance({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  return (
    <CollapsibleCard title={t('products.view.sections.pricingFinance')}>
      <FieldGrid>
        {india && <Row label={t('products.view.fields.mrpExGst')} value={money(f, p.mrp_ex_gst)} />}
        <Row label={t('products.view.fields.costPrice')} value={p.made_by_us ? t('productSuppliers.madeByUs') : money(f, p.cost_price)} />
        <Row label={t('productForm.ribbon.title')} value={ribbonText(t, p)} />
        <Row label={t('products.view.fields.taxClass')} value={word(t, 'commercial', p.tax_class, 'tax_')} />
        <Row label={t('products.view.fields.inclusiveTax')} value={p.inclusive_tax ? t('products.view.yes') : t('products.view.no')} />
        {india && <Row label={t('products.view.fields.codAllowed')} value={p.is_cod_allowed ? t('products.view.yes') : t('products.view.no')} />}
      </FieldGrid>
    </CollapsibleCard>
  )
}

// Fragile, hazardous and flammable stand at the top of the page (ProductSummary).
function PhysicalCompliance({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const hasCertifications = Array.isArray(p.certifications) && p.certifications.length
  const empty =
    !p.material &&
    !p.finish &&
    !p.size &&
    !p.color &&
    !p.shelf_life_days &&
    !hasCertifications &&
    !p.compliance_standard &&
    !p.safety_rating &&
    !p.warranty_months &&
    !p.perishable &&
    !p.serialized
  return (
    <CollapsibleCard title={t('products.view.sections.physicalCompliance')}>
      {empty ? (
        <p className="text-xs italic text-foreground-muted">{t('products.view.noCompliance')}</p>
      ) : (
        <div className="space-y-3">
          <FieldGrid>
            <Row label={t('products.view.fields.material')} value={p.material} />
            <Row label={t('products.view.fields.finish')} value={p.finish} />
            <Row label={t('products.view.fields.size')} value={p.size} />
            <Row label={t('products.view.fields.color')} value={p.color} />
            <Row label={t('products.view.fields.colorHex')} value={p.color_hex} mono />
            <Row label={t('products.view.fields.shelfLifeDays')} value={p.shelf_life_days} />
            <Row label={t('products.view.fields.certifications')} value={listOrNull(p.certifications)} wide />
            <Row label={t('products.view.fields.complianceStandard')} value={p.compliance_standard} />
            <Row label={t('products.view.fields.safetyRating')} value={p.safety_rating} />
            <Row
              label={t('products.view.fields.warranty')}
              value={
                !p.warranty_months
                  ? null
                  : p.warranty_type
                    ? t('products.view.warrantyMonthsTyped', { count: Number(p.warranty_months), type: word(t, 'compliance', p.warranty_type, 'warranty_') })
                    : t('products.view.warrantyMonths', { count: Number(p.warranty_months) })
              }
            />
          </FieldGrid>
          <div className="flex flex-wrap gap-2 empty:hidden">
            {p.perishable && <Badge tone="green">{t('products.view.badges.perishable')}</Badge>}
            {p.serialized && <Badge tone="blue">{t('products.view.badges.serialized')}</Badge>}
          </div>
        </div>
      )}
    </CollapsibleCard>
  )
}

function Lifecycle({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  // launch_date and discontinue_date are DATE columns: India's zone keeps their day in any store.
  const f = createFormatters(useLocale())
  return (
    <CollapsibleCard title={t('products.view.sections.lifecycle')}>
      <FieldGrid>
        <Row label={t('products.view.fields.launchDate')} value={day(f, p.launch_date)} />
        <Row label={t('products.view.fields.discontinueDate')} value={day(f, p.discontinue_date)} />
        <Row label={t('products.view.fields.sortOrder')} value={p.sort_order} />
        <Row label={t('products.view.fields.views')} value={p.views_count} />
        <Row label={t('products.view.fields.sales')} value={p.sales_count} />
        {p.is_bundle && <Row label={t('products.view.fields.bundle')} value={t('products.view.yes')} />}
        {p.is_digital && (
          <>
            <Row label={t('products.view.fields.digitalProduct')} value={t('products.view.yes')} />
            <Row label={t('products.view.fields.downloadableByDefault')} value={p.downloadable ? t('products.view.yes') : null} />
            <Row label={t('products.view.fields.licenseType')} value={p.license_type} />
            <Row label={t('products.view.fields.fileFormat')} value={p.file_format} />
            <Row label={t('products.view.fields.platformCompat')} value={listOrNull(p.platform_compatibility)} />
          </>
        )}
      </FieldGrid>
    </CollapsibleCard>
  )
}

function Commercial({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const keys = ['model_number', 'series', 'pack_size', 'moq', 'lead_time_days', 'return_window_days', 'replacement_policy']
  if (!keys.some(k => p[k] != null && p[k] !== '')) return null
  return (
    <CollapsibleCard title={t('products.view.sections.commercial')}>
      <FieldGrid>
        <Row label={t('products.view.fields.modelNo')} value={p.model_number} mono />
        <Row label={t('products.view.fields.series')} value={p.series} />
        <Row label={t('products.view.fields.packSize')} value={p.pack_size} />
        <Row label="MOQ" value={p.moq} />
        <Row label={t('products.view.fields.leadTimeDays')} value={p.lead_time_days} />
        <Row label={t('products.view.fields.returnWindowDays')} value={p.return_window_days} />
        <Row label={t('products.view.fields.replacementPolicy')} value={text(p.replacement_policy)} wide />
      </FieldGrid>
    </CollapsibleCard>
  )
}

function LegalMetrology({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const keys = ['manufacturer_name', 'packer_name', 'importer_name', 'consumer_care', 'mfg_month_year', 'net_quantity', 'best_before']
  if (!keys.some(k => p[k] != null && p[k] !== '')) return null
  return (
    <CollapsibleCard title={t('products.view.sections.legalMetrology')}>
      <FieldGrid>
        <Row label={t('products.view.fields.manufacturer')} value={p.manufacturer_name} />
        <Row label={t('products.view.fields.manufacturerAddress')} value={text(p.manufacturer_address)} wide />
        <Row label={t('products.view.fields.packer')} value={p.packer_name} />
        <Row label={t('products.view.fields.packerAddress')} value={text(p.packer_address)} wide />
        <Row label={t('products.view.fields.importer')} value={p.importer_name} />
        <Row label={t('products.view.fields.importerAddress')} value={text(p.importer_address)} wide />
        <Row label={t('products.view.fields.netQuantity')} value={p.net_quantity != null ? `${Number(p.net_quantity)} ${p.net_quantity_unit ?? ''}`.trim() : null} />
        <Row label={t('products.view.fields.mfgMonthYear')} value={month(f, p.mfg_month_year)} />
        <Row label={t('products.view.fields.bestBefore')} value={p.best_before} />
        <Row label={t('products.view.fields.consumerCare')} value={text(p.consumer_care)} wide />
      </FieldGrid>
    </CollapsibleCard>
  )
}

function Usage({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  if (!p.in_the_box && !p.usage_instructions && !p.care_instructions && !p.safety_warnings) return null
  return (
    <CollapsibleCard title={t('products.view.sections.usageCare')}>
      <FieldGrid>
        <Row label={t('products.view.fields.inTheBox')} value={text(p.in_the_box)} wide />
        <Row label={t('products.view.fields.usage')} value={text(p.usage_instructions)} wide />
        <Row label={t('products.view.fields.care')} value={text(p.care_instructions)} wide />
        <Row label={t('products.view.fields.safetyWarnings')} value={text(p.safety_warnings)} wide />
      </FieldGrid>
    </CollapsibleCard>
  )
}

function Faqs({ faqs }: { faqs: any[] }) {
  const t = useTranslations('admin.commerce')
  if (!faqs?.length) return null
  return (
    <CollapsibleCard title={t('products.view.sections.faqs', { count: faqs.length })}>
      <dl className="space-y-3">
        {faqs.map(f => (
          <div key={f.id}>
            <dt className="text-sm font-medium text-foreground">
              {f.question}
              {f.published === false && <span className="ms-2 text-xs font-normal text-foreground-muted">{t('products.view.hidden')}</span>}
            </dt>
            <dd className="mt-0.5 whitespace-pre-line text-sm text-foreground-secondary">{f.answer}</dd>
          </div>
        ))}
      </dl>
    </CollapsibleCard>
  )
}

function Internal({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  if (!p.internal_notes && !p.source_url) return null
  return (
    <CollapsibleCard title={t('products.view.sections.internal')}>
      <FieldGrid>
        <Row label={t('products.view.fields.notes')} value={text(p.internal_notes)} wide />
        <Row label={t('products.view.fields.sourceUrl')} value={p.source_url} mono wide />
      </FieldGrid>
    </CollapsibleCard>
  )
}

function SeoAudience({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  return (
    <CollapsibleCard title={t('products.view.sections.seoAudience')}>
      <FieldGrid>
        <Row label={t('products.view.fields.metaTitle')} value={p.meta_title} wide />
        <Row label={t('products.view.fields.metaDescription')} value={p.meta_description} wide />
        <Row label={t('products.view.fields.metaKeywords')} value={listOrNull(p.meta_keywords)} wide />
        <Row label={t('products.view.fields.ageRating')} value={p.age_rating} />
        <Row label={t('products.view.fields.searchable')} value={p.is_searchable ? t('products.view.yes') : t('products.view.no')} />
        <Row label={t('products.view.fields.targetGender')} value={word(t, 'audience', p.target_gender)} />
        <Row label={t('products.view.fields.targetAudience')} value={listOrNull(p.target_audience)} />
        <Row label={t('products.view.fields.ageRange')} value={p.age_min != null || p.age_max != null ? `${p.age_min ?? '—'} – ${p.age_max ?? '—'}` : null} />
      </FieldGrid>
    </CollapsibleCard>
  )
}

/** The product's groups, always in this order: its words and codes, how it sells, ships and complies, how it is found,
 * then what the page adds (`children`: suppliers, AI) and the store's own notes. */
export function DetailSections({ p, variants, children }: { p: any; variants: any[]; children?: ReactNode }) {
  const t = useTranslations('admin.commerce')
  return (
    <GroupList>
      <Description p={p} />
      {p.specifications && Object.keys(p.specifications).length > 0 && <Specifications specs={p.specifications} />}
      <Details p={p} />
      <CollapsibleCard title={t('barcodes.title')}>
        <ProductBarcodesCard productId={p.id} />
      </CollapsibleCard>
      <PricingFinance p={p} />
      {p.is_subscription && (
        <CollapsibleCard title={t('products.view.sections.subscription')}>
          <SubscriptionDetails p={p} variants={variants} />
        </CollapsibleCard>
      )}
      <Commercial p={p} />
      <Shipping p={p} />
      <PhysicalCompliance p={p} />
      <LegalMetrology p={p} />
      <Usage p={p} />
      <Faqs faqs={p.faqs} />
      <SeoAudience p={p} />
      <Lifecycle p={p} />
      {children}
      <Internal p={p} />
    </GroupList>
  )
}
