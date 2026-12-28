import 'server-only'
import { outreachPool } from '@controller/lib/outreach/db'
import { setShopStatus } from '@controller/lib/outreach/shops/store'
import { addSuppression } from '@controller/lib/outreach/suppress'

// What a shop's own "Remove" means on the list it came from: a no, for good and on every channel.

/** The lists a preview's shop can come from (`source`), its id there being `sourceRef`. */
export const FROM_SHOP_LIST = 'shop_list'
export const FROM_CONTACT = 'contact'

const PHONE: Record<string, string> = {
  [FROM_SHOP_LIST]: 'SELECT phone FROM outreach_shops WHERE id::text = $1',
  [FROM_CONTACT]: 'SELECT phone FROM outreach_contacts WHERE id::text = $1',
}

export async function saidNo(source: string | null, ref: string | null): Promise<void> {
  if (!source || !ref || !PHONE[source]) return
  const r = await outreachPool().query(PHONE[source], [ref])
  if (!r.rows[0]) return
  if (source === FROM_SHOP_LIST) await setShopStatus([ref], 'dropped', 'shop')
  const phone = r.rows[0].phone as string | null
  if (phone) await addSuppression(phone, { reason: 'Removed its store preview', source: 'store_preview', actor: 'shop' })
}
