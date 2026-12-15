import { redirect } from 'next/navigation'
import { controllerPageArea } from '@/lib/controller-auth/page'

export default async function MarketingPage() {
  await controllerPageArea('marketing')
  redirect('/marketing/campaigns')
}
