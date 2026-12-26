import 'server-only'
import { platformSwitch } from './platform-switch'

// Whether stores outside India can get past the waitlist. Off by default.
export const INTL_SIGNUPS_SETTING = 'intl_signups_enabled'

export const intlSignupsEnabled = (): Promise<boolean> => platformSwitch(INTL_SIGNUPS_SETTING, 'INTL_SIGNUPS_ENABLED')
