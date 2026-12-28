import { splitFilterValues } from '@jeffi/list-filters/client'

/** A list request's filters, empty ones left out. A field named in `several` may carry more than one value ("IN|US"). */
export const queryFilters = (sp: URLSearchParams, several: readonly string[]): Record<string, string | string[]> =>
  Object.fromEntries([...sp].filter(([, v]) => v).map(([k, v]) => [k, several.includes(k) ? splitFilterValues(v, { commas: true }) : v]))
