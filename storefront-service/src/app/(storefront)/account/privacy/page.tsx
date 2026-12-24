import PrivacyClient from './PrivacyClient'
import { renderAccountFrame } from '@/components/visitor/site/code/parts/utility/site-page'

// Download my data, framed by the store's AI-designed account pages when it has them.
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  return renderAccountFrame(await searchParams, <PrivacyClient />)
}
