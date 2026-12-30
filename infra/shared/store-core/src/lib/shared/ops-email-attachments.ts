import 'server-only'
import type { Translate } from '@jeffi/i18n'
import { queryOne } from '@/lib/shared/db'
import { buildOrderDocuments, missingDocScope, MAX_DOCUMENT_ORDERS, NothingToDownload, type OrderDoc } from '@/lib/documents/order-documents'
import { attachmentAvailable, type OpsEmailConfig } from '@/lib/shared/ops-email-config'
import { getStoreRegion } from '@/lib/region/store-region-server'

// The daily email's attachments: one PDF of the chosen documents for the orders waiting to ship. Invoices
// are read as an admin: whoever last saved the settings while still active, else the oldest owner.

const BUILD_BUDGET_MS = 120_000

export interface OpsAttachments {
  attachments: Array<{ filename: string; content: Buffer; contentType: string }>
  /** What was attached, or why nothing was. Empty when no attachment is set up. */
  note: string
  /** The same note in a recipient's language (email.briefing). i18n-keys: email.briefing.attach* */
  noteIn?: (t: Translate) => string
}

const noteOnly = (note: string, noteIn: (t: Translate) => string): OpsAttachments => ({ attachments: [], note, noteIn })

export function wantedDocs(cfg: OpsEmailConfig, planHas: (scope: string) => boolean): OrderDoc[] {
  const a = cfg.attachments
  return [
    a.invoices && attachmentAvailable('invoices', planHas) ? ('invoice' as const) : null,
    a.slips && attachmentAvailable('slips', planHas) ? ('packing_slip' as const) : null,
    a.labels && attachmentAvailable('labels', planHas) ? ('label' as const) : null,
  ].filter((d): d is OrderDoc => !!d)
}

export async function buildOpsAttachments(
  cfg: OpsEmailConfig,
  orderIds: string[],
  planHas: (scope: string) => boolean,
  packingSlipsUrl: string
): Promise<OpsAttachments> {
  const wanted = wantedDocs(cfg, planHas)
  if (!wanted.length) return { attachments: [], note: '' }
  if (!orderIds.length) return noteOnly('No orders waiting to ship, so nothing is attached.', t => t('attachNoOrders'))

  const actor = await queryOne<{ id: string; role: string; scopes: string[] | null }>(
    `SELECT id::text, role, scopes FROM admins
      WHERE is_active = TRUE AND (id = $1::uuid OR role = 'super_admin')
      ORDER BY (id = $1::uuid) DESC NULLS LAST, created_at ASC LIMIT 1`,
    [cfg.updatedBy ?? null]
  )
  if (!actor) return { attachments: [], note: '' }
  const { storedAdminScopes } = await import('@/lib/auth/stored-scopes')
  const admin = { adminId: actor.id, role: actor.role, scopes: (await storedAdminScopes(actor.role, actor.scopes)).filter(planHas) }
  const docs = wanted.filter(d => !missingDocScope(admin, [d]))
  if (!docs.length) return { attachments: [], note: '' }

  const ids = orderIds.slice(0, MAX_DOCUMENT_ORDERS)
  const fallback = `Download them from Packing slips: ${packingSlipsUrl}`
  try {
    const built = await Promise.race([
      buildOrderDocuments({ orderIds: ids, docs, labelSize: cfg.attachments.labelSize, admin }),
      new Promise<'timeout'>(r => setTimeout(() => r('timeout'), BUILD_BUDGET_MS).unref?.()),
    ])
    if (built === 'timeout') return noteOnly(`The documents took too long to build. ${fallback}`, t => t('attachSlow', { url: packingSlipsUrl }))
    if (!built) return { attachments: [], note: '' }
    const count = built.orderNumbers.length
    const mb = cfg.attachments.maxMb
    if (built.pdf.length > mb * 1024 * 1024)
      return noteOnly(`The documents for ${count} orders are over ${mb} MB. ${fallback}`, t => t('attachTooBig', { count, mb, url: packingSlipsUrl }))
    const skipped = Object.values(built.skipped).flat().length
    const example = (await getStoreRegion()).isIndia ? 'labels before the shipment is booked' : 'invoices not issued yet'
    return {
      attachments: [{ filename: `orders-to-ship-${new Date().toISOString().slice(0, 10)}.pdf`, content: Buffer.from(built.pdf), contentType: 'application/pdf' }],
      note: `Attached: documents for ${count} order${count === 1 ? '' : 's'} waiting to ship${skipped ? ` (${skipped} not ready yet, such as ${example})` : ''}.`,
      noteIn: t => t(skipped ? 'attachedSkipped' : 'attached', { count, skipped }),
    }
  } catch (err) {
    if (err instanceof NothingToDownload) return noteOnly('None of the waiting orders has these documents yet.', t => t('attachNone'))
    console.error('[ops-email] attachments', err)
    return noteOnly(`The documents could not be built. ${fallback}`, t => t('attachFailed', { url: packingSlipsUrl }))
  }
}
