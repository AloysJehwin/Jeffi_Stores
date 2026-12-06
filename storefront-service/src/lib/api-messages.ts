// Customer-facing API routes answer in English (store-core and the routes share these texts), so each route is wrapped
// to translate its JSON `error` by exact text. An unknown text passes through; non-JSON bodies are never read.
// i18n-keys: common.apiErrors.*
// i18n-keys: auth.errors.business.*
// i18n-keys: account.errors.sessions.*
// i18n-keys: account.errors.notifications.*
// i18n-keys: account.errors.aiAssistant.*
// i18n-keys: account.errors.businessHome.*
// i18n-keys: account.errors.quotes.*
// i18n-keys: account.errors.vault.*
// i18n-keys: ui.chat.errors.*
// i18n-keys: portal.errors.forms.*
// i18n-keys: storefront.errors.reviews.*
// i18n-keys: storefront.errors.legal.*
import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'

type Translate = (key: string, values?: Record<string, string | number>) => string

const MESSAGES: Record<string, string> = {
  Unauthorized: 'common.apiErrors.unauthorized',
  Forbidden: 'common.apiErrors.forbidden',
  'Not found': 'common.apiErrors.notFound',
  'Internal server error': 'common.apiErrors.internalError',
  Failed: 'common.apiErrors.failed',
  'Missing token': 'common.apiErrors.missingToken',
  'Invalid request': 'common.apiErrors.invalidRequest',
  'Validation failed': 'common.apiErrors.validationFailed',
  'Not available': 'common.apiErrors.notAvailable',
  'Logout failed': 'common.apiErrors.logoutFailed',

  'idToken or accessToken required': 'auth.errors.business.tokenRequired',
  'No business account found. Please sign up.': 'auth.errors.business.noAccount',
  'All fields are required': 'auth.errors.business.allFieldsRequired',
  'A business account with this email already exists': 'auth.errors.business.accountExists',
  'All business fields are required': 'auth.errors.business.businessFieldsRequired',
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

  'Session not found': 'account.errors.sessions.notFound',
  'Notification not found': 'account.errors.notifications.notFound',
  'Invalid signal': 'account.errors.aiAssistant.invalidSignal',
  'aiQueryId is required': 'account.errors.aiAssistant.queryIdRequired',
  'AI query not found': 'account.errors.aiAssistant.queryNotFound',
  'Failed to load your business home': 'account.errors.businessHome.loadFailed',

  'Account pending approval': 'account.errors.quotes.pendingApproval',
  'At least one item is required': 'account.errors.quotes.itemRequired',
  'Cannot edit this quote': 'account.errors.quotes.cannotEdit',
  'Cannot message on a closed quote': 'account.errors.quotes.closed',
  'Message is required': 'account.errors.quotes.messageRequired',
  'counter_items must be an array': 'account.errors.quotes.counterNotArray',
  'Each counter item needs rfq_item_id and a non-negative offered_price': 'account.errors.quotes.counterInvalid',
  'One or more counter items do not belong to this RFQ': 'account.errors.quotes.counterNotYours',
  'Only rejected RFQs can be resubmitted': 'account.errors.quotes.onlyRejectedResubmit',
  'Source RFQ has no items': 'account.errors.quotes.noItems',

  'Invalid file': 'account.errors.vault.invalidFile',
  'Download not available': 'account.errors.vault.downloadUnavailable',
  'Failed to open file': 'account.errors.vault.openFailed',
  'Invalid productId': 'account.errors.vault.invalidProduct',

  'Could not start the chat': 'ui.chat.errors.startFailed',
  'Only closing a chat is supported': 'ui.chat.errors.onlyClose',
  'This chat is closed': 'ui.chat.errors.closed',
  'Attachment not found': 'ui.chat.errors.attachmentNotFound',
  'Files can be up to 25 MB': 'ui.chat.errors.fileTooBig',
  'No file': 'ui.chat.errors.noFile',
  'Upload failed': 'ui.chat.errors.uploadFailed',
  'Unsupported language': 'ui.chat.errors.unsupportedLanguage',

  'Form not found': 'portal.errors.forms.notFound',
  'This form is no longer accepting submissions': 'portal.errors.forms.closed',
  'Invalid form data': 'portal.errors.forms.invalidData',
  'A valid email address is required': 'portal.errors.forms.emailRequired',
  'A screenshot image is required': 'portal.errors.forms.screenshotRequired',
  'Screenshot must be under 5MB': 'portal.errors.forms.screenshotTooLarge',
  'This email has already submitted a review for this form': 'portal.errors.forms.alreadySubmitted',
  'Failed to upload screenshot, please try again': 'portal.errors.forms.uploadFailed',

  'Invalid rating': 'storefront.errors.reviews.invalidRating',
  'Comment required': 'storefront.errors.reviews.commentRequired',
  'Token expired or invalid': 'storefront.errors.reviews.tokenExpired',
  'Already reviewed': 'storefront.errors.reviews.alreadyReviewed',

  'Failed to generate PDF': 'storefront.errors.legal.pdfFailed',
}

const PATTERNS: [RegExp, string, string[]][] = [[/^"(.+)" is required$/, 'portal.errors.forms.fieldRequired', ['label']]]

export function apiMessage(message: string, t: Translate): string {
  if (Object.hasOwn(MESSAGES, message)) return t(MESSAGES[message])
  for (const [pattern, key, names] of PATTERNS) {
    const found = pattern.exec(message)
    if (found) return t(key, Object.fromEntries(names.map((name, i) => [name, found[i + 1]])))
  }
  return message
}

/** Puts a JSON response's `error` into the shopper's language; status, other fields and headers stay. */
export async function translateApiError(response: Response): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('application/json')) return response
  const body = await response.clone().json().catch(() => null)
  if (typeof body?.error !== 'string') return response
  const error = apiMessage(body.error, await getTranslations())
  if (error === body.error) return response
  return NextResponse.json({ ...body, error }, { status: response.status, headers: response.headers })
}

export function withApiErrors<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => translateApiError(await handler(...args))
}
