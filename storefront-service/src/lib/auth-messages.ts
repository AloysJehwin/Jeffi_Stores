// store-core's OTP and social sign-up checks answer in English (other apps share them), so shopper routes translate
// the ones they know. An unknown message is passed through. i18n-keys: auth.errors.*
type Translate = (key: string) => string

const KEYS: Record<string, string> = {
  'No OTP found. Please request a new one.': 'otpMissing',
  'Too many failed attempts. Please request a new OTP.': 'otpTooManyAttempts',
  'Invalid OTP. Please try again.': 'otpInvalid',
  'Your sign-up session expired. Please sign in again.': 'signupSessionExpired',
  'First name is required': 'firstNameRequired',
  'Enter a valid 10-digit mobile number': 'invalidMobile',
  'Enter a valid date of birth': 'invalidDob',
  'Enter a valid email address': 'invalidEmail',
  'Please verify your email address first': 'verifyEmailFirst',
  'An account with this email already exists. Please sign in.': 'accountExists',
  'This email or mobile number is already in use by another account.': 'emailOrMobileInUse',
  'Failed to create account': 'createFailed',
}

export function authMessage(message: string, t: Translate): string {
  const key = KEYS[message]
  return key ? t(`errors.${key}`) : message
}
