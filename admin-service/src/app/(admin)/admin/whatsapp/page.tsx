import Link from 'next/link'
import { PageBody, PageHeader } from '@/components/admin/kit'
import WhatsAppSettingsPanel from '@/components/admin/whatsapp/WhatsAppSettingsPanel'

export const dynamic = 'force-dynamic'

// Conversations > WhatsApp: link the store's own WhatsApp number here; its chats open in Support.
export default function WhatsAppPage() {
  return (
    <PageBody>
      <PageHeader title="WhatsApp" description="Your store's own WhatsApp number: link it here and chat with customers from the admin panel." />
      <p className="mb-4 text-sm text-foreground-secondary">
        Chats on your linked number are in{' '}
        <Link href="/admin/support" className="font-medium text-accent-500 hover:underline">
          Support
        </Link>
        .
      </p>
      <WhatsAppSettingsPanel />
    </PageBody>
  )
}
