import type { RenderDocumentRequest } from '@jeffi/api-contracts'
import { INDIA_REGION, type StoreRegion } from '@jeffi/i18n'

type RegimeFields = { tax_regime?: RenderDocumentRequest['tax_regime']; seller: { country?: string } }

/** Indian GST (GSTIN, HSN, CGST/SGST/IGST) only for a seller in India; a seller with no country is in India.
 * 'simple' prints like 'none' until it has lines of its own. */
export function documentGst(req: RegimeFields): boolean {
  return (req.seller.country ?? INDIA_REGION.country) === INDIA_REGION.country && (req.tax_regime ?? 'in_gst') === 'in_gst'
}

/** What a request leaves out: the seller is in the tenant's country, and there issues under the tenant's regime; the
 * amounts are in the tenant's currency. */
export function withRegionDefaults(req: RenderDocumentRequest, region: Pick<StoreRegion, 'country' | 'taxRegime' | 'currency'>): RenderDocumentRequest & { currency: string } {
  const country = req.seller.country ?? region.country
  const taxRegime = req.tax_regime ?? (country === region.country ? region.taxRegime : undefined)
  return { ...req, currency: req.currency ?? region.currency, seller: { ...req.seller, country }, ...(taxRegime ? { tax_regime: taxRegime } : {}) }
}
