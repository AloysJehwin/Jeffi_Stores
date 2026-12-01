// What GET /api/controller/providers/central returns for the Central providers page. Never a secret.

export type CentralSource = 'saved' | 'env' | 'none'

export interface CentralStatus {
  /** saved in the controller, from env, or not set. */
  source: CentralSource
  /** Masked key id (Razorpay) or the last characters of the token (Delhivery). */
  hint: string | null
  mode?: 'live' | 'test' | null
  secretSet?: boolean
  webhookSecretSet?: boolean
  webhookUrl?: string
}

export interface CentralProvidersPayload {
  razorpay: CentralStatus
  delhivery: CentralStatus
}

export const CENTRAL_URL = '/api/controller/providers/central'
