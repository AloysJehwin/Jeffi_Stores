import Link from './EcomLink'
import { getTranslations } from 'next-intl/server'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { listPlans } from '@/lib/tenant-registry'
import OwnerAuthForm from './OwnerAuthForm'
import LinkChoice from './_auth/LinkChoice'
import { CheckMark } from './Shapes'
import AuthArt, { authPoints } from './AuthArt'
import { typedAbout, typedStoreName } from './_ui/store-name'
import { linkUsedUp, linkView, readSignInLink, signInNext } from '@controller/lib/ecom/sign-in-link'

// Full-page split auth layout: branded value panel (left) + form (right).
// Collapses to a single column on mobile with a compact brand header.
// Server-guarded: an already-signed-in owner is bounced to the dashboard so the
// auth form is never shown to an authenticated session. A plan picked on the pricing page
// (?plan=&interval=) is carried through to /onboard, and so are ?service=showcase, which /onboard sends on to the Showcase
// builder, ?service=store (straight to the store wizard), and the shop name and words typed on the first page (?name=, ?about=), which the store step and the site's brief start with. ?next= returns to a
// claim link, a dashboard page or a store preview's "make this my store" (signInNext), and nowhere else. ?k= is a sign-in
// link's code: the number behind it is looked up here and reaches the form only masked; an ended link opens the plain
// form, which says so. An owner signed in to another account chooses between the link's number and staying.

export default async function AuthSplit({
  mode,
  plan,
  interval,
  next,
  service,
  name,
  about,
  k,
}: {
  mode: 'signup' | 'signin'
  plan?: string
  interval?: string
  next?: string
  service?: string
  name?: string
  about?: string
  k?: string
}) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const h = await headers()
  const signals = {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  }
  const owner = await resolveOwnerSession(sid, signals as any).catch(() => null)
  const plans = plan ? await listPlans('store', { cached: true }).catch(() => []) : []
  const picked = plan && plans.some(p => p.slug === plan) ? `plan=${plan}&interval=${interval === 'yearly' ? 'yearly' : 'monthly'}` : null
  const shop = service === 'showcase' ? null : typedStoreName(name)
  const sells = service === 'showcase' ? null : typedAbout(about)
  const onboardQuery =
    [picked ?? (service === 'showcase' || service === 'store' ? `service=${service}` : null), shop ? `name=${encodeURIComponent(shop)}` : null, sells ? `about=${encodeURIComponent(sells)}` : null].filter(Boolean).join('&') || null
  const found = mode === 'signin' ? await readSignInLink(k) : null
  const link = found && !linkUsedUp(found) ? found : null
  // Signed in already: the link's page only for the owner it was made for; anyone else is asked, not sent on.
  const otherAccount = !!owner && !!link && owner.phone !== link.phone
  const returnTo = (link && !otherAccount ? link.next : null) ?? signInNext(next)
  const home = returnTo ?? (onboardQuery ? `/onboard?${onboardQuery}` : '/dashboard')
  if (owner && !otherAccount) redirect(home)
  const t = await getTranslations('controller.ecom')
  const points = authPoints(t)
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <AuthArt title={t('auth.split.title')} points={points} footnote={t('auth.split.footnote')} />

      {/* Form panel */}
      <div className="flex flex-col justify-center px-4 py-10 sm:px-12 sm:py-12 bg-surface">
        {/* mobile brand */}
        <Link href="/" className="lg:hidden flex items-center gap-2 font-display font-black text-xl text-foreground mb-8 self-center max-md:relative max-md:hit-44">
          <span className="ecom-accent-bg inline-flex items-center justify-center w-8 h-8 rounded-full text-white text-sm font-display font-black">
            J
          </span>
          Jeffi Commerce
        </Link>
        {otherAccount && link ? (
          <LinkChoice last4={link.phone.slice(-4)} stay={home} />
        ) : (
          <OwnerAuthForm
            mode={mode}
            onboardQuery={onboardQuery}
            returnTo={returnTo}
            link={link && k ? linkView(k, link) : null}
            linkEnded={mode === 'signin' && !!k && !link}
          />
        )}
        <div className="lg:hidden mt-10 w-full max-w-sm mx-auto rounded-3xl org-mist p-5">
          <p className="font-display font-black text-lg leading-snug text-foreground">
            {t('auth.split.title')}
          </p>
          <ul className="mt-4 space-y-2.5">
            {points.map((p, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-foreground-secondary">
                <span className="mt-0.5 inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full org-mint">
                  <CheckMark className="w-3 h-3 org-mint-text" />
                </span>
                <span className="min-w-0">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
