import { api, appFetch, appHeaders, authHeaders, BASE_URL, errorText } from './client'

/** GET /api/orders/[id]/bank-transfer: where to send the money and how the proof stands. */
export interface BankTransferInfo {
  /** A transfer made through Razorpay: no account of ours and no proof. */
  via?: 'razorpay'
  order: { id: string; number: string; total: number; status: string; paymentStatus: string }
  bank: { holder: string; accountNumber: string; ifsc: string; bankName: string; branch: string; instructions: string } | null
  proof: { status: 'pending' | 'approved' | 'rejected'; utr: string; amount: number; paidOn: string; rejectReason: string | null; files: number; submittedAt: string } | null
  canSubmit: boolean
  limits: { files: number; bytes: number }
}

export interface ProofFile {
  uri: string
  name: string
  type: string
  size: number | null
}

export function getBankTransfer(orderId: string): Promise<BankTransferInfo> {
  return api<BankTransferInfo>(`/api/orders/${orderId}/bank-transfer`)
}

export async function sendBankProof(orderId: string, proof: { files: ProofFile[]; utr: string; amount: string; paidOn: string }): Promise<void> {
  const fd = new FormData()
  for (const f of proof.files) fd.append('files', { uri: f.uri, name: f.name, type: f.type } as unknown as Blob)
  fd.append('utr', proof.utr)
  fd.append('amount', proof.amount)
  fd.append('paidOn', proof.paidOn)
  // Not api(): it would label the multipart body as JSON.
  const res = await appFetch(`${BASE_URL}/api/orders/${orderId}/bank-transfer`, {
    method: 'POST',
    headers: { ...appHeaders(), ...(await authHeaders()) },
    body: fd,
  })
  if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({})), res.status))
}
