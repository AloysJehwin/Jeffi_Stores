// label: A wide picture as a banner, then a strong colour block with the headline beside the lead and the actions, the maker's line in small badges
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-700 text-white">
              <BusinessPicture index={0}>
                {p => p.image && (
                  <div className="relative aspect-[16/9] overflow-hidden bg-primary-800 md:aspect-[21/9]">
                    <div className="absolute inset-0">
                      <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                    </div>
                  </div>
                )}
              </BusinessPicture>
              <div className="mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 md:grid md:grid-cols-12 md:items-end md:gap-10 md:pb-16 md:pt-12">
                <div className="md:col-span-7">
                  <Reveal effect="fade-up">
                    <h1 className="break-words font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  </Reveal>
                  <p className="mt-5 flex flex-wrap gap-2">
                    <span className="rounded-md bg-accent-400 px-2.5 py-1 text-sm font-bold text-secondary-900">{w.eyebrow}</span>
                    {b.location && <span className="rounded-md bg-secondary-900 px-2.5 py-1 text-sm font-bold text-white">{b.location}</span>}
                  </p>
                </div>
                <div className="mt-7 md:col-span-5 md:mt-0">
                  <p className="max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.lead}</p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-md bg-accent-400 px-6 text-base font-bold text-secondary-900 transition-colors hover:bg-accent-300"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-md border-2 border-white/80 px-6 text-base font-bold text-white transition-colors hover:bg-white hover:text-primary-700"
                    >
                      {w.cta2}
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
