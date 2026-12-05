// English raised by the shared client helpers (lib/client), shown in the viewer's language. Anything else shows as is.
// i18n-keys: controller.console.account.serverErrors.*
const KEYS: Record<string, string> = {
  'Request failed': 'account.serverErrors.requestFailed',
  'This passkey is already registered on this account.': 'account.serverErrors.passkeyExists',
  'The passkey prompt failed.': 'account.serverErrors.passkeyPrompt',
  'Popup was blocked. Please allow popups and try again.': 'account.serverErrors.popupBlocked',
  'Sign-in timed out. Please try again.': 'account.serverErrors.signInTimedOut',
}

export const clientError = (t: (key: string) => string, message: string): string => (KEYS[message] ? t(KEYS[message]) : message)
