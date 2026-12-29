import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { MAX_FILTER_VALUES, isFilterLimitError } from '@jeffi/list-filters/client'

/** A route's answer to an address with more values in one filter than it takes: a 400 with a plain sentence. */
export async function filterLimitAnswer(err: unknown): Promise<NextResponse | null> {
  if (!isFilterLimitError(err)) return null
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.filters.tooManyValues', { max: MAX_FILTER_VALUES, count: err.count }), code: err.code }, { status: 400 })
}
