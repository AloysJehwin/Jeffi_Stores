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
  /** When and by whom the saved account was last written; null for env or not set. */
  savedAt: string | null
  savedBy: string | null
  /** Razorpay only: the last webhook receipt on the platform account. */
  lastWebhookAt?: string | null
  usage: CentralUsage
}

/** Active stores on the platform account versus their own. */
export interface CentralUsage {
  /** Razorpay: stores paid out through Route (linked account set). */
  storesOnRoute?: number
  /** Delhivery: stores shipping on the platform account. */
  storesOnPlatform?: number
  storesOwn: number
}

export interface CentralProvidersPayload {
  razorpay: CentralStatus
  delhivery: CentralStatus
}

export const CENTRAL_URL = '/api/controller/providers/central'
