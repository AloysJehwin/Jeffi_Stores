import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'

export const dynamic = 'force-dynamic'

// Placeholder until the section lands.
export default async function Page() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return <h1 className="text-xl font-semibold text-foreground">{t('googleAds.title')}</h1>
}
