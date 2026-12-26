// Customer routes answer in English; each is wrapped to put its JSON `error`, `message` and `fields` texts into the
// visitor's language by exact text. Unknown texts pass through; non-JSON bodies are never read.
import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { GSTIN_INVALID } from '@/lib/auth/signup-tax-id'

type Translate = (key: string, values?: Record<string, string | number>) => string

const MESSAGES: Record<string, string> = {
  Unauthorized: 'common.apiErrors.unauthorized', // i18n-keys: common.apiErrors.*
  Forbidden: 'common.apiErrors.forbidden',
  'Not found': 'common.apiErrors.notFound',
  'Internal server error': 'common.apiErrors.internalError',
  Failed: 'common.apiErrors.failed',
  'Missing token': 'common.apiErrors.missingToken',
  'Invalid request': 'common.apiErrors.invalidRequest',
  'Validation failed': 'common.apiErrors.validationFailed',
  'Not available': 'common.apiErrors.notAvailable',
  'Logout failed': 'common.apiErrors.logoutFailed',
  "Couldn't translate this text": 'common.apiErrors.translateFailed',

  'This file type is not allowed': 'common.apiErrors.drive.notAllowed',
  'The file is empty': 'common.apiErrors.drive.empty',
  'The file content does not match its type': 'common.apiErrors.drive.mismatch',
  'This HEIC image could not be read; please send a JPEG': 'common.apiErrors.drive.heic',
  'The image could not be read': 'common.apiErrors.drive.unreadable',
  'Storage quota exceeded': 'common.apiErrors.drive.quota',

  'Must be exactly 6 digits': 'common.apiErrors.fields.sixDigits',
  'Must not be empty': 'common.apiErrors.fields.notEmpty',
  'Must be a 10-digit Indian mobile number': 'common.apiErrors.fields.mobile',
  'productId or variantId is required': 'common.apiErrors.fields.productOrVariant',
  'productId is required': 'common.apiErrors.fields.product',
  'Please accept the auto-debit terms': 'common.apiErrors.fields.autoDebitTerms',
  'Write a message or attach a file': 'common.apiErrors.fields.messageOrFile',
  'At least one field must be provided': 'common.apiErrors.fields.atLeastOne',

  'Login successful': 'common.apiMessages.loginSuccessful', // i18n-keys: common.apiMessages.*
  'Logged out successfully': 'common.apiMessages.loggedOut',
  'Account created successfully': 'common.apiMessages.accountCreated',
  'Business account created successfully': 'common.apiMessages.businessAccountCreated',
  'OTP sent': 'common.apiMessages.otpSent',
  'Mobile number verified': 'common.apiMessages.mobileVerified',

  'idToken or accessToken required': 'auth.errors.business.tokenRequired', // i18n-keys: auth.errors.business.*
  'No business account found. Please sign up.': 'auth.errors.business.noAccount',
  'All fields are required': 'auth.errors.business.allFieldsRequired',
  'A business account with this email already exists': 'auth.errors.business.accountExists',
  'All business fields are required': 'auth.errors.business.businessFieldsRequired',
  [GSTIN_INVALID]: 'auth.errors.business.gstinInvalid',
  'Account is inactive': 'auth.errors.accountInactive',
  'Login failed': 'auth.errors.loginFailed',
  'Email and OTP are required': 'auth.errors.emailOtpRequired',
  'Please verify your OTP first': 'auth.errors.verifyOtpFirst',
  'Enter a valid 10-digit mobile number': 'auth.errors.invalidMobile',
  'Enter a valid date of birth': 'auth.errors.invalidDob',
  'Failed to create account': 'auth.errors.createFailed',
  'Invalid Google token': 'auth.errors.invalidGoogleToken',
  'Authentication failed': 'auth.errors.authFailed',
  'First name is required': 'auth.errors.firstNameRequired',
  'This email or mobile number is already in use by another account.': 'auth.errors.emailOrMobileInUse',
  'No OTP found. Please request a new one.': 'auth.errors.otpMissing',
  'Too many failed attempts. Please request a new OTP.': 'auth.errors.otpTooManyAttempts',
  'Invalid OTP. Please try again.': 'auth.errors.otpInvalid',

  'Session not found': 'account.errors.sessions.notFound', // i18n-keys: account.errors.sessions.*
  'Notification not found': 'account.errors.notifications.notFound', // i18n-keys: account.errors.notifications.*
  'Invalid signal': 'account.errors.aiAssistant.invalidSignal', // i18n-keys: account.errors.aiAssistant.*
  'aiQueryId is required': 'account.errors.aiAssistant.queryIdRequired',
  'AI query not found': 'account.errors.aiAssistant.queryNotFound',
  'Failed to load your business home': 'account.errors.businessHome.loadFailed', // i18n-keys: account.errors.businessHome.*

  'Account pending approval': 'account.errors.quotes.pendingApproval', // i18n-keys: account.errors.quotes.*
  'At least one item is required': 'account.errors.quotes.itemRequired',
  'Cannot edit this quote': 'account.errors.quotes.cannotEdit',
  'Cannot message on a closed quote': 'account.errors.quotes.closed',
  'Message is required': 'account.errors.quotes.messageRequired',
  'counter_items must be an array': 'account.errors.quotes.counterNotArray',
  'Each counter item needs rfq_item_id and a non-negative offered_price': 'account.errors.quotes.counterInvalid',
  'One or more counter items do not belong to this RFQ': 'account.errors.quotes.counterNotYours',
  'Only rejected RFQs can be resubmitted': 'account.errors.quotes.onlyRejectedResubmit',
  'Source RFQ has no items': 'account.errors.quotes.noItems',

  'Invalid file': 'account.errors.vault.invalidFile', // i18n-keys: account.errors.vault.*
  'Download not available': 'account.errors.vault.downloadUnavailable',
  'Failed to open file': 'account.errors.vault.openFailed',
  'Invalid productId': 'account.errors.vault.invalidProduct',

  'Could not start the chat': 'ui.chat.errors.startFailed', // i18n-keys: ui.chat.errors.*
  'Only closing a chat is supported': 'ui.chat.errors.onlyClose',
  'This chat is closed': 'ui.chat.errors.closed',
  'Attachment not found': 'ui.chat.errors.attachmentNotFound',
  'Files can be up to 25 MB': 'ui.chat.errors.fileTooBig',
  'No file': 'ui.chat.errors.noFile',
  'Upload failed': 'ui.chat.errors.uploadFailed',
  'Unsupported language': 'ui.chat.errors.unsupportedLanguage',

  'Form not found': 'portal.errors.forms.notFound', // i18n-keys: portal.errors.forms.*
  'This form is no longer accepting submissions': 'portal.errors.forms.closed',
  'Invalid form data': 'portal.errors.forms.invalidData',
  'A valid email address is required': 'portal.errors.forms.emailRequired',
  'A screenshot image is required': 'portal.errors.forms.screenshotRequired',
  'Screenshot must be under 5MB': 'portal.errors.forms.screenshotTooLarge',
  'This email has already submitted a review for this form': 'portal.errors.forms.alreadySubmitted',
  'Failed to upload screenshot, please try again': 'portal.errors.forms.uploadFailed',

  'Invalid rating': 'storefront.errors.reviews.invalidRating', // i18n-keys: storefront.errors.reviews.*
  'Comment required': 'storefront.errors.reviews.commentRequired',
  'Token expired or invalid': 'storefront.errors.reviews.tokenExpired',
  'Already reviewed': 'storefront.errors.reviews.alreadyReviewed',

  'Failed to generate PDF': 'storefront.errors.legal.pdfFailed', // i18n-keys: storefront.errors.legal.*
}

const PATTERNS: [RegExp, string, string[]][] = [
  [/^"(.+)" is required$/, 'portal.errors.forms.fieldRequired', ['label']],
  [/^Files can be up to (\d+) MB$/, 'common.apiErrors.drive.tooBig', ['mb']],
]

export function apiMessage(message: string, t: Translate): string {
  if (Object.hasOwn(MESSAGES, message)) return t(MESSAGES[message])
  for (const [pattern, key, names] of PATTERNS) {
    const found = pattern.exec(message)
    if (found) return t(key, Object.fromEntries(names.map((name, i) => [name, found[i + 1]])))
  }
  return message
}

/** Puts a JSON response's `error`, `message` and `fields` texts into the shopper's language; status, the rest and headers stay. */
export async function translateApiError<R extends Response>(response: R): Promise<R | NextResponse> {
  if (!response.headers.get('content-type')?.includes('application/json')) return response
  const body = await response.clone().json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response
  const fields = body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields) ? (body.fields as Record<string, unknown>) : null
  if (typeof body.error !== 'string' && typeof body.message !== 'string' && !fields) return response
  const t = await getTranslations()
  let changed = false
  const swap = (text: unknown) => {
    if (typeof text !== 'string') return text
    const out = apiMessage(text, t)
    if (out !== text) changed = true
    return out
  }
  const next = { ...body, error: swap(body.error), message: swap(body.message) }
  if (body.error === undefined) delete next.error
  if (body.message === undefined) delete next.message
  if (fields) next.fields = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, swap(v)]))
  if (!changed) return response
  return NextResponse.json(next, { status: response.status, headers: response.headers })
}

export function withApiErrors<A extends unknown[], R extends Response>(handler: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R | NextResponse> => translateApiError(await handler(...args))
}
