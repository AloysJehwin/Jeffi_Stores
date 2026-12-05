import { getTranslations } from 'next-intl/server'
import AuthSplit from '@controller/app/(ecom)/ecom/AuthSplit'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('auth.signInTitle') }
}

export default async function EcomSignInPage({ searchParams }: { searchParams: Promise<{ plan?: string; interval?: string; next?: string }> }) {
  const { plan, interval, next } = await searchParams
  return <AuthSplit mode="signin" plan={plan} interval={interval} next={next} />
}
