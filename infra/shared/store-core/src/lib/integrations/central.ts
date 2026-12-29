// Central providers: the platform's own Razorpay and Delhivery accounts. Jeffi Stores collects and ships on them;
// stores on Route or on the platform Delhivery account use them too. Env only (the platform secrets).

export interface CentralRazorpay {
  key_id: string
  key_secret: string
  webhook_secret?: string
}

export interface CentralDelhivery {
  token: string
}

export interface CentralShiprocket {
  email: string
  password: string
}

export type CentralProvider = 'razorpay' | 'delhivery' | 'shiprocket'

export async function centralRazorpay(): Promise<CentralRazorpay | null> {
  const key_id = process.env.RAZORPAY_KEY_ID || ''
  const key_secret = process.env.RAZORPAY_KEY_SECRET || ''
  if (!key_id || !key_secret) return null
  return { key_id, key_secret, webhook_secret: process.env.RAZORPAY_WEBHOOK_SECRET || undefined }
}

export async function centralDelhivery(): Promise<CentralDelhivery | null> {
  const token = process.env.DELHIVERY_API_KEY || process.env.DELHIVERY_TOKEN || ''
  return token ? { token } : null
}

export async function centralShiprocket(): Promise<CentralShiprocket | null> {
  const email = process.env.SHIPROCKET_EMAIL || ''
  const password = process.env.SHIPROCKET_PASSWORD || ''
  return email && password ? { email, password } : null
}
