import 'server-only'
import { outreachPool } from '@controller/lib/outreach/db'
import { refusedAmong, saysNo } from '@controller/lib/outreach/mail/no-contact'
import { setShopStatus } from '@controller/lib/outreach/shops/store'

// A shop's no, both ways: one that said it gets no preview, and its own "Remove" is one, for good and on every channel.

/** The lists a preview's shop can come from (`source`), its id there being `sourceRef`. */
export const FROM_SHOP_LIST = 'shop_list'
export const FROM_CONTACT = 'contact'

const SHOP: Record<string, string> = {
  [FROM_SHOP_LIST]: `SELECT phone, email, status = 'dropped' AS no FROM outreach_shops WHERE id::text = $1`,
  [FROM_CONTACT]: `SELECT phone, extra->>'email' AS email, status IN ('opted_out', 'suppressed', 'not_interested') AS no FROM outreach_contacts WHERE id::text = $1`,
}

async function shopBehind(source: string | null | undefined, ref: string | null | undefined): Promise<{ phone: string | null; email: string | null; no: boolean } | null> {
  if (!source || !ref || !SHOP[source]) return null
  const r = await outreachPool().query(SHOP[source], [ref])
  return r.rows[0] ?? null
}

/** It said no on any channel, or somebody took it off the list. */
export async function wantsNone(source: string | null | undefined, ref: string | null | undefined): Promise<boolean> {
  const shop = await shopBehind(source, ref)
  return !!shop && (shop.no || (await refusedAmong({ phones: [shop.phone], emails: [shop.email] })).size > 0)
}

export async function saidNo(source: string | null, ref: string | null): Promise<void> {
  const shop = await shopBehind(source, ref)
  if (!shop) return
  if (source === FROM_SHOP_LIST) await setShopStatus([ref!], 'dropped', 'shop')
  await saysNo({ phones: [shop.phone], emails: [shop.email] }, { as: 'manual', why: 'preview', source: 'store_preview', actor: 'shop' })
}
