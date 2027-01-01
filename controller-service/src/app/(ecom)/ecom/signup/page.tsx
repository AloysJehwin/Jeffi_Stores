import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import AuthSplit from '@controller/app/(ecom)/ecom/AuthSplit'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/signup', title: t('auth.signUpTitle'), noindex: true })
}

export default async function EcomSignUpPage({ searchParams }: { searchParams: Promise<{ plan?: string; interval?: string; next?: string; service?: string; name?: string; about?: string }> }) {
  const { plan, interval, next, service, name, about } = await searchParams
  return <AuthSplit mode="signup" plan={plan} interval={interval} next={next} service={service} name={name} about={about} />
}
