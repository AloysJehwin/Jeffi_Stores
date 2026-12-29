import 'server-only'
import { outreachPool } from '@controller/lib/outreach/db'
import { setShopStatus } from '@controller/lib/outreach/shops/store'
import { addSuppression, isSuppressed } from '@controller/lib/outreach/suppress'

// A shop's no, both ways: one that said it gets no preview, and its own "Remove" is one, for good and on every channel.

/** The lists a preview's shop can come from (`source`), its id there being `sourceRef`. */
export const FROM_SHOP_LIST = 'shop_list'
export const FROM_CONTACT = 'contact'

const SHOP: Record<string, string> = {
  [FROM_SHOP_LIST]: `SELECT phone, status = 'dropped' AS no FROM outreach_shops WHERE id::text = $1`,
  [FROM_CONTACT]: `SELECT phone, status IN ('opted_out', 'suppressed', 'not_interested') AS no FROM outreach_contacts WHERE id::text = $1`,
}

/** It said no on any channel, or somebody took it off the list. */
export async function wantsNone(source: string | null | undefined, ref: string | null | undefined): Promise<boolean> {
  if (!source || !ref || !SHOP[source]) return false
  const r = await outreachPool().query(SHOP[source], [ref])
  const shop = r.rows[0] as { phone: string | null; no: boolean } | undefined
  return !!shop && (shop.no || (!!shop.phone && (await isSuppressed(shop.phone))))
}

export async function saidNo(source: string | null, ref: string | null): Promise<void> {
  if (!source || !ref || !SHOP[source]) return
  const r = await outreachPool().query(SHOP[source], [ref])
  if (!r.rows[0]) return
  if (source === FROM_SHOP_LIST) await setShopStatus([ref], 'dropped', 'shop')
  const phone = r.rows[0].phone as string | null
  if (phone) await addSuppression(phone, { reason: 'Removed its store preview', source: 'store_preview', actor: 'shop' })
}
