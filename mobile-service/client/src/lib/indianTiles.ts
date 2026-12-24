// Promises only an Indian store makes: GST invoices and input credit, cash on delivery, UPI. A store abroad shows no
// home tile that makes one, saved or built in.
const INDIAN = /\bGST(IN)?\b|cash on delivery|\bCOD\b|\bUPI\b/i

export const indianPromise = (...texts: (string | null | undefined)[]): boolean => texts.some(t => INDIAN.test(t ?? ''))
