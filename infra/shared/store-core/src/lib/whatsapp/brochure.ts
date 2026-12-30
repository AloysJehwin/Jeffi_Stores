import 'server-only'
import { getBrochureProductsByIds } from '@/lib/queries'
import { generateBrochurePDF, loadBrochureStore } from '@/lib/documents/brochure-pdf'
import type { SessionRow } from '@/lib/support/sessions'
import { postMessage } from '@/lib/support/messages'
import type { AgentRef } from '@/lib/support/admin'
import { attachmentOf, storeChatFile } from '@/lib/support/inbox/files'
import { isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import type { SupportMessage } from '@/lib/support/types'
import { takeChat } from './products'

// "Send as brochure PDF" in the product picker: the same PDF as Products › Brochure, kept in the chat's private
// Drive folder (never the public bucket) and posted as a document. Window open only.

export const MAX_BROCHURE_PRODUCTS = 30

export interface BrochureInput {
  productIds: string[]
  showPrices: boolean
  title?: string | null
}

export async function sendBrochureToChat(session: SessionRow, input: BrochureInput, agent: AgentRef): Promise<SupportMessage> {
  if (isWhatsAppChat(session) && !windowOf(session).open) throw windowClosed()
  const ids = [...new Set(input.productIds)]
  if (!ids.length || ids.length > MAX_BROCHURE_PRODUCTS) throw new InboxError(`Pick between 1 and ${MAX_BROCHURE_PRODUCTS} products.`, 400)
  const products = await getBrochureProductsByIds(ids)
  if (!products.length) throw new InboxError('None of those products is available any more.', 404)
  const title = input.title?.trim().slice(0, 120) || undefined
  const store = await loadBrochureStore()
  const bytes = await generateBrochurePDF(products, { store, title, showPrices: input.showPrices })
  const slug = (title || 'brochure').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'brochure'
  const chat = await takeChat(session, agent)
  const file = await storeChatFile(chat, agent.adminId, { bytes, name: `${slug}-${new Date().toISOString().slice(0, 10)}.pdf`, mime: 'application/pdf' })
  return postMessage({
    session: chat,
    sender: 'admin',
    adminId: agent.adminId,
    text: title ?? `Catalogue: ${products.length} product${products.length === 1 ? '' : 's'}`,
    attachments: [attachmentOf(file)],
    entityType: 'product',
    entityId: products[0].id,
  })
}
