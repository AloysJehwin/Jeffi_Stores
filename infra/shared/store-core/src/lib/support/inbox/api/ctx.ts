import type { Admin } from '../../http'
import type { SessionRow } from '../../sessions'

/** What a gate hands the shared route bodies: who is asking and, for a chat route, the chat. */
export interface AdminCtx {
  admin: Admin
}
export interface ChatCtx extends AdminCtx {
  session: SessionRow
}
