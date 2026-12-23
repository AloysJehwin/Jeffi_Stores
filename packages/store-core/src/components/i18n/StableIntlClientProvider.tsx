'use client'

import { useMemo, type ComponentProps } from 'react'
import { NextIntlClientProvider } from 'next-intl'

// A live refresh (router.refresh) sends the same messages again as a new object. Keeping the old one while the text is
// unchanged keeps every t() the same function, so effects keyed on it don't run again (a reload, a reset view, a
// skeleton) each time the page refreshes.
export default function StableIntlClientProvider({ messages, ...rest }: ComponentProps<typeof NextIntlClientProvider>) {
  const text = JSON.stringify(messages ?? null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const kept = useMemo(() => messages, [text])
  return <NextIntlClientProvider {...rest} messages={kept} />
}
