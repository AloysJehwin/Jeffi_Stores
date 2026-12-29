import { chattyTable } from './tables'

/** A page path (without the /admin or /controller prefix) and the tables its data comes from; null never refreshes. */
export type LiveRoute = { path: RegExp; tables: RegExp | null }

const strip = (pathname: string) => pathname.replace(/^\/(admin|controller)(?=\/|$)/, '') || '/'

/** Whether a change to `tables` concerns the page at `pathname`. The first rule whose path matches decides; a page
 *  no rule covers refreshes for any table but the chatty ones (lib/live/tables.ts), and only for its own store. */
export function liveConcerns(routes: LiveRoute[], pathname: string, tables: string[], ownStore = true): boolean {
  const path = strip(pathname)
  const rule = routes.find(r => r.path.test(path))
  if (rule) return rule.tables ? tables.some(t => rule.tables!.test(t)) : false
  return ownStore && tables.some(t => !chattyTable(t))
}
