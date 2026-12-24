import { currentRegion } from '../stores/regionStore'
import { formPhone, phoneLooksValid, toE164 } from './phone'

// The store's phone rule for the forms: an Indian store keeps today's 10 digits, any other takes the E.164 number the
// phone field gives. Outside React too (submit handlers), so it reads the region as it stands.

/** Today's 10 digits in an Indian store; elsewhere a number its country takes. */
export const phoneOk = (phone: string): boolean => phoneLooksValid(phone, currentRegion().country)

/** E.164 for the auth and profile routes: India's code before an Indian store's 10 digits, the field's value elsewhere. */
export const e164 = (phone: string): string => toE164(phone, currentRegion().country) ?? phone

/** A saved number as the phone field holds it: an Indian store's 10 digits, anywhere else the whole number. */
export const fieldPhone = (saved: string | null | undefined): string => formPhone(saved, currentRegion().country)

/** The message for a number the rule refuses (mobile.accountShared). */
export const phoneErrorKey = (): 'errors.invalidMobile' | 'errors.invalidPhone' => (currentRegion().isIndia ? 'errors.invalidMobile' : 'errors.invalidPhone')
