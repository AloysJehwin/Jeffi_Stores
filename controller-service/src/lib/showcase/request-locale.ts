import 'server-only'
import { getLocale } from 'next-intl/server'

/** The reader's language for a price in an answer; the default without one. A stream reads it before it starts. */
export async function requestLocale(): Promise<string | undefined> {
  try {
    return await getLocale()
  } catch {
    return undefined
  }
}
