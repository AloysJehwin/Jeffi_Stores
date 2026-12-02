import WhatsAppApp from '@/components/admin/whatsapp/app/WhatsAppApp'

export const dynamic = 'force-dynamic'

// Conversations > WhatsApp: link the store's own number, then chat with customers and suppliers full screen.
// The app owns the viewport below the admin top bar (no PageHeader, no padding).
export default function WhatsAppPage() {
  return (
    <div className="h-full min-h-0">
      <WhatsAppApp />
    </div>
  )
}
