// What GET /api/controller/providers/central returns for the Central providers page. Never a secret.

export interface CentralStatus {
  /** The account's keys are in the platform secrets. */
  configured: boolean
  /** Masked key id (Razorpay) or the last characters of the token (Delhivery). */
  hint: string | null
  mode?: 'live' | 'test' | null
  secretSet?: boolean
  webhookSecretSet?: boolean
  webhookUrl?: string
  /** Razorpay only: the last webhook receipt on the platform account. */
  lastWebhookAt?: string | null
  usage: CentralUsage
}

/** Active stores on the platform account versus their own. */
export interface CentralUsage {
  /** Razorpay: stores paid out through Route (linked account set). */
  storesOnRoute?: number
  /** Delhivery, Shiprocket: stores shipping on the platform account. */
  storesOnPlatform?: number
  storesOwn: number
}

export interface CentralProvidersPayload {
  razorpay: CentralStatus
  delhivery: CentralStatus
  shiprocket: CentralStatus
}

/** The env vars each account is read from. */
export const CENTRAL_ENV = {
  razorpay: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
  delhivery: ['DELHIVERY_API_KEY'],
  shiprocket: ['SHIPROCKET_EMAIL', 'SHIPROCKET_PASSWORD'],
} as const

export const CENTRAL_URL = '/api/controller/providers/central'
