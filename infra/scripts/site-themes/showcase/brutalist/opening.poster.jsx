// label: A poster block with the name and headline
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="border-b-4 border-secondary-900 bg-primary-500 text-secondary-900">
              <div className="mx-auto grid max-w-7xl grid-cols-1 lg:grid-cols-12">
                <div className="border-b-4 border-secondary-900 px-4 py-12 sm:px-6 md:py-20 lg:col-span-8 lg:border-b-0 lg:border-e-4 lg:px-8">
                  <h1 className="break-words font-display text-5xl font-bold uppercase leading-[0.92] tracking-tight sm:text-7xl lg:text-8xl text-balance">{b.name}</h1>
                  <p className="mt-4 font-mono text-sm font-bold uppercase tracking-widest">{w.eyebrow}</p>
                  <p className="mt-8 max-w-2xl border-t-4 border-secondary-900 pt-6 font-display text-2xl font-bold uppercase leading-tight sm:text-3xl text-balance">{w.headline}</p>
                </div>
                <div className="flex flex-col justify-between gap-8 bg-surface px-4 py-10 sm:px-6 md:py-14 lg:col-span-4 lg:px-8">
                  <p className="text-base sm:text-lg text-pretty">{w.lead}</p>
                  <div className="flex flex-col gap-4">
                    <span className="relative block">
                      <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                      <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-14 items-center justify-between gap-3 border-2 border-secondary-900 bg-accent-500 px-6 py-3 font-display text-lg font-bold uppercase text-secondary-900">
                        {w.cta}
                        <Icon name={w.reach.icon} size="md" className="text-secondary-900" />
                      </Link>
                    </span>
                    <Link href="#services" className="flex min-h-12 items-center justify-between gap-3 border-2 border-secondary-900 px-6 font-mono text-sm font-bold uppercase tracking-wider text-secondary-900 hover:bg-primary-100">
                      {w.cta2}
                      <Icon name="arrow-right" size="sm" />
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
