import { notFound } from 'next/navigation'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Whether an id can name a record: records are keyed by UUID. */
export const isRecordId = (id: string): boolean => UUID.test(id)

/** The id in a record page's address. Anything that is no UUID ("new", a typo) is not found, before the database fails
 *  on it. */
export function recordId(id: string): string {
  if (!isRecordId(id)) notFound()
  return id
}
