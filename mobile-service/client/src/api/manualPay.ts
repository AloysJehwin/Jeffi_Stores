import { api, appFetch, appHeaders, authHeaders, BASE_URL, errorText } from './client'
import type { ProofFile } from './bankTransfer'

export type ManualMethodType = 'paypal' | 'wise' | 'intl_bank' | 'zelle' | 'venmo' | 'cash_app' | 'interac' | 'pix' | 'mpesa' | 'other'
export type PayeeField = 'account' | 'holder' | 'bankName' | 'swift' | 'routing' | 'bankAddress'

/** A way to pay the store directly (PayPal, Wise, a bank abroad…), as /api/store-config lists it. */
export interface ManualMethod {
  id: string
  type: ManualMethodType | string
  name: string
  payee: Partial<Record<PayeeField, string>>
  link: string
  qrUrl: string
  instructions: string
  requireReference: boolean
  requireScreenshot: boolean
}

/** The order's payment choice for a manual method, as the web's review page sends it. */
export const manualChoice = (id: string) => `method:${id}` as const
export const manualMethodIdOf = (choice: string | null | undefined): string | null =>
  choice?.startsWith('method:') ? choice.slice('method:'.length) || null : null

/** GET /api/orders/[id]/manual-payment: where to pay and how the shopper's record stands. Older servers send no
 *  currency: the store's own is meant then. */
export interface ManualPayInfo {
  order: { id: string; number: string; total: number; currency?: string; status: string; paymentStatus: string }
  method: ManualMethod | null
  proof: { status: 'pending' | 'approved' | 'rejected'; reference: string; amount: number; paidOn: string; rejectReason: string | null; files: number; submittedAt: string } | null
  canSubmit: boolean
  limits: { files: number; bytes: number }
}

export function getManualPay(orderId: string): Promise<ManualPayInfo> {
  return api<ManualPayInfo>(`/api/orders/${orderId}/manual-payment`)
}

export async function sendManualProof(orderId: string, proof: { files: ProofFile[]; reference: string; amount: string; paidOn: string }): Promise<void> {
  const fd = new FormData()
  for (const f of proof.files) fd.append('files', { uri: f.uri, name: f.name, type: f.type } as unknown as Blob)
  fd.append('reference', proof.reference)
  fd.append('amount', proof.amount)
  fd.append('paidOn', proof.paidOn)
  // Not api(): it would label the multipart body as JSON.
  const res = await appFetch(`${BASE_URL}/api/orders/${orderId}/manual-payment`, {
    method: 'POST',
    headers: { ...appHeaders(), ...(await authHeaders()) },
    body: fd,
  })
  if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({})), res.status))
}
