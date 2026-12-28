import OpenHandoff from '@/components/admin/pwa/OpenHandoff'

// Links from mails and WhatsApp come here (lib/admin/open-link) and go on to an admin already open. Data-free.
export default async function OpenPage({ searchParams }: { searchParams: Promise<{ to?: string | string[] }> }) {
  const { to } = await searchParams
  return <OpenHandoff to={typeof to === 'string' ? to : null} />
}
