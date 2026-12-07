// WhatsApp's Cloud API hands over no content for some messages (one-time codes from other businesses, view-once
// media, polls); the intake stores this marker instead. They can only be read in WhatsApp on the phone.
const MARKER = /^\[unsupported message type(?::\s*[\w-]+)?\]$/

export const isPhoneOnlyText = (text: string | null | undefined): boolean => !!text && MARKER.test(text.trim())
