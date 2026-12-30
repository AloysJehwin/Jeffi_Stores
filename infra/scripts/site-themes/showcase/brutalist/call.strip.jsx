// label: A running strip and a dark call band
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="call-title" className="border-b-4 border-secondary-900">
          <div aria-hidden="true" className="border-b-4 border-secondary-900 bg-primary-500 py-3 text-secondary-900">
            <Marquee speed="normal" direction="left" pauseOnHover>
              <span className="flex items-center gap-6 px-3 font-display text-2xl font-bold uppercase sm:text-3xl">
                {w.cta}
                <Icon name="sparkle" size="md" />
                {w.cta}
                <Icon name="sparkle" size="md" />
                {w.cta}
                <Icon name="sparkle" size="md" />
              </span>
            </Marquee>
          </div>
          <div className="bg-secondary-900 text-white">
            <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between md:py-16 lg:px-8">
              <div className="max-w-2xl">
                <h2 id="call-title" className="font-display text-3xl font-bold uppercase leading-none tracking-tight text-white sm:text-5xl text-balance">{w.call_title}</h2>
                <p className="mt-4 text-base text-white/80 md:text-lg text-pretty">{w.call_lead}</p>
              </div>
              <span className="relative inline-block shrink-0 self-start md:self-auto">
                <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-white" />
                <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-14 items-center gap-3 border-2 border-white bg-accent-500 px-7 font-display text-lg font-bold uppercase text-secondary-900">
                  <Icon name={w.reach.icon} size="md" />
                  {w.reach.label}
                </Link>
              </span>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
