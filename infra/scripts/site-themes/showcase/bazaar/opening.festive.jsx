// label: A sweet counter: the headline on a festive band over a row of pictures
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-700 text-white">
              <div className="mx-auto max-w-6xl px-4 pb-10 pt-10 sm:px-6 md:pb-14 md:pt-14">
                <p className="flex flex-wrap justify-center gap-2">
                  <span className="rounded-full bg-accent-400 px-3 py-1 text-sm font-bold text-secondary-900">{w.eyebrow}</span>
                  {b.location && <span className="rounded-full bg-secondary-900 px-3 py-1 text-sm font-bold text-white">{b.location}</span>}
                </p>
                <Reveal effect="fade-up">
                  <h1 className="mx-auto mt-5 max-w-4xl break-words text-center font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mx-auto mt-5 max-w-2xl text-center text-lg leading-relaxed text-white/90 text-pretty">{w.lead}</p>
                </Reveal>
                <div className="mx-auto mt-7 flex max-w-xl flex-wrap justify-center gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-accent-400 px-6 text-base font-bold text-secondary-900 transition-colors hover:bg-accent-300"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full border-2 border-white/80 px-6 text-base font-bold text-white transition-colors hover:bg-white hover:text-primary-700"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <div className="mt-10 flex gap-2 empty:hidden sm:gap-4">
                  <BusinessPicture index={0}>
                    {p => p.image && (
                      <div className="relative aspect-[3/4] min-w-0 flex-1 overflow-hidden rounded-t-full border-4 border-accent-400 bg-primary-800 sm:aspect-[4/5]">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 33vw, 50vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                  <BusinessPicture index={1}>
                    {p => p.image && (
                      <div className="relative aspect-[3/4] min-w-0 flex-1 overflow-hidden rounded-t-full border-4 border-accent-400 bg-primary-800 sm:aspect-[4/5]">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 33vw, 50vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                  <BusinessPicture index={2}>
                    {p => p.image && (
                      <div className="relative hidden aspect-[4/5] min-w-0 flex-1 overflow-hidden rounded-t-full border-4 border-accent-400 bg-primary-800 sm:block">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="33vw" className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                  </BusinessPicture>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
