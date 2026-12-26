// Promises only an Indian store makes: GST invoices and input credit, cash on delivery, UPI. A store abroad shows no
// home tile that makes one, saved or built in.
const INDIAN = /\bGST(IN)?\b|cash on delivery|\bCOD\b|\bUPI\b/i

export const indianPromise = (...texts: (string | null | undefined)[]): boolean => texts.some(t => INDIAN.test(t ?? ''))

/** The order review's promises. No store sets a dispatch time, so only India's stores name one. */
export const reviewPromises = (isIndia: boolean) => (['sameDay', 'tracked', 'packaging'] as const).filter(id => isIndia || id !== 'sameDay')
