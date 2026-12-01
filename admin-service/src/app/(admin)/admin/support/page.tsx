import { getAdminSession } from '@/lib/auth/admin-auth'
import SupportInbox from '@/components/admin/support/SupportInbox'

export const dynamic = 'force-dynamic'

// Conversations > Support: the chats, the open thread and the customer tools side by side, full screen like WhatsApp.
// The inbox owns the viewport below the admin top bar (no PageHeader, no padding).
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ s?: string; filter?: string }> }) {
  const [{ s, filter }, admin] = await Promise.all([searchParams, getAdminSession()])
  return (
    <div className="h-full min-h-0">
      <SupportInbox initialId={s ?? null} initialFilter={filter === 'approval' ? 'approval' : null} me={admin?.adminId ?? null} />
    </div>
  )
}
