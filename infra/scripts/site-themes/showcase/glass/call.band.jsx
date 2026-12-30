// label: A deep band asking to get in touch
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="call-title" className="bg-surface px-3 py-6 sm:px-5 md:py-10">
          <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-gradient-to-br from-primary-800 via-primary-900 to-secondary-900 px-6 py-12 text-center shadow-xl shadow-primary-900/20 sm:px-10 md:py-16">
            <div aria-hidden="true" className="absolute -start-16 -top-20 -z-10 h-64 w-64 rounded-full bg-accent-500/40 blur-3xl" />
            <div aria-hidden="true" className="absolute -bottom-24 -end-10 -z-10 h-64 w-64 rounded-full bg-primary-400/40 blur-3xl" />
            <h2 id="call-title" className="mx-auto max-w-2xl font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">{w.call_title}</h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-white/90 md:text-lg text-pretty">{w.call_lead}</p>
            <Link
              href={w.reach.href}
              target={w.reach.target}
              className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-semibold text-secondary-900 shadow-lg shadow-secondary-900/30 transition hover:bg-primary-50 whitespace-nowrap"
            >
              <Icon name={w.reach.icon} size="sm" className="text-primary-700" />
              {w.cta}
            </Link>
          </div>
        </section>
      )}
    </Words>
  )
}
