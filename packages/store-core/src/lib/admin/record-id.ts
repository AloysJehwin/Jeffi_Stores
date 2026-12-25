import { notFound } from 'next/navigation'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The id in a record page's address. Records are keyed by UUID: anything else ("new", a typo) is not found,
 *  before the database fails on it. */
export function recordId(id: string): string {
  if (!UUID.test(id)) notFound()
  return id
}
