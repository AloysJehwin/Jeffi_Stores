'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import ProductStockMovements from '@/components/admin/ProductStockMovements'
import { ChangeLog } from '@/components/admin/change-log'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { EntityPage, ErrorState, PageBody } from '@/components/admin/kit'
import { AiEnrichmentDialog, AiIntelligenceCard } from './_components/ai'
import { CollapsibleCard, GroupList } from './_components/CollapsibleCard'
import { DetailSections } from './_components/DetailSections'
import { ProductGallery } from './_components/ProductGallery'
import ProductMediaGallery from '@/components/media/ProductMediaGallery'
import { DocumentList } from '@/components/media/MediaItemView'
import { resolveMedia } from '@/lib/catalog/product-media-shared'
import { ProductHeader } from './_components/ProductHeader'
import { ProductSummary } from './_components/ProductSummary'
import ProductViewLoading from './_components/ProductViewLoading'
import { SellingUnitsCard } from './_components/SellingUnitsCard'
import { SupplierDetailsCard } from './_components/SupplierDetailsCard'
import { VariantsTable } from './_components/VariantsTable'
import { useBootstrapStockNotice, useProduct, useShelfStock, useStatusToggles } from './_components/hooks'
import { PICTURE, unitsOnPage, type HeldDraft } from './_components/product-view'

export default function ProductViewClient({
  id,
  hasInventory = true,
  heldDraft,
  draftsPanel,
}: {
  id: string
  hasInventory?: boolean
  /** Another admin holds the draft: open it read-only instead of starting one. */
  heldDraft?: HeldDraft | null
  /** Open drafts of this product (server-rendered EntityDrafts). */
  draftsPanel?: ReactNode
}) {
  const t = useTranslations('admin.commerce')
  const tCore = useTranslations('admin.core')
  const fmt = useStoreFormatters()
  const canWriteProducts = useCanWrite('products')
  const canEnrich = useHasScope('catalog_enrichment:read')
  const canShelving = useHasScope('shelving:read')
  const { product, loading, reload } = useProduct(id)
  const shelf = useShelfStock(id, canShelving)
  const status = useStatusToggles()
  const [aiOpen, setAiOpen] = useState(false)
  const [showDraftModal, setShowDraftModal] = useState(false)
  useBootstrapStockNotice(id)

  if (!loading && (!product || product.error)) {
    return (
      <PageBody>
        <ErrorState
          title={t('products.view.notFound')}
          actionNode={
            <Link href={ap('/admin/products')} className="control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary">
              {t('products.view.back')}
            </Link>
          }
        />
      </PageBody>
    )
  }

  if (loading || !product) return <ProductViewLoading shelves={canShelving} movements={hasInventory} />

  const p = product
  const shown = (d?: string) => (d ? fmt.date(d) : '—')
  const images: any[] = p.product_images || []
  const variants: any[] = p.product_variants || []
  const units = unitsOnPage(p)
  const media = resolveMedia(p.media ?? [])

  // One order on every screen: the summary (beside the pictures from lg up), the variants, the groups, then the history.
  return (
    <EntityPage
      header={<ProductHeader p={p} heldDraft={heldDraft} canEnrich={canEnrich} onAi={() => setAiOpen(true)} onEdit={() => setShowDraftModal(true)} />}
      notices={draftsPanel}
      main={
        <>
          {/* Beside each other both columns end on one line: the picture takes the height of the cards, the last card what is left. */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 xl:grid-cols-4">
            <div className="flex min-w-0 flex-col gap-4 lg:col-span-2 xl:col-span-3 [&>:last-child]:grow">
              <ProductSummary p={p} shelf={canShelving ? shelf : null} />
              {units && <SellingUnitsCard p={p} units={units} />}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              {/* product_media at product scope (every kind); the image tables are the fallback. */}
              <ProductMediaGallery items={media} ar slides aspect={PICTURE} emptyNode={<ProductGallery images={images} name={p.name} aspect={PICTURE} />} />
              <DocumentList items={media} />
            </div>
          </div>
          {p.has_variants && variants.length > 0 && (
            <VariantsTable productId={id} productActive={p.is_active} variants={variants} units={units} shelfStock={shelf.rows} canWrite={canWriteProducts} status={status} />
          )}
          <DetailSections p={p} variants={variants}>
            {hasInventory && <SupplierDetailsCard productId={id} />}
            <AiIntelligenceCard p={p} />
          </DetailSections>
          {/* What happened to it: rows like the groups', in a list of their own. */}
          <GroupList>
            {hasInventory && (
              <CollapsibleCard title={t('stockMovements.title')} flush>
                <ProductStockMovements productId={id} bare />
              </CollapsibleCard>
            )}
            <CollapsibleCard title={tCore('changeLog.title')}>
              <ChangeLog kind="product" id={id} variant="plain" preset="product" version={p.updated_at} />
            </CollapsibleCard>
          </GroupList>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted">
            <span>{t('products.view.created', { date: shown(p.created_at) })}</span>
            <span>{t('products.view.updated', { date: shown(p.updated_at) })}</span>
          </p>
          {showDraftModal && (
            <DraftConfirmModal
              productId={p.id}
              productName={p.name}
              productSku={p.sku || null}
              existingDraftId={null}
              backUrl={`/admin/products/${p.id}`}
              onClose={() => setShowDraftModal(false)}
            />
          )}
          {aiOpen && (
            <AiEnrichmentDialog
              productId={id}
              onClose={() => setAiOpen(false)}
              onApproved={() => {
                setAiOpen(false)
                reload()
              }}
            />
          )}
        </>
      }
    />
  )
}
