// label: A warm welcome: the headline over a wide picture framed like a tray
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-accent-50 text-secondary-900">
              <div className="mx-auto max-w-5xl px-5 pb-14 pt-10 text-center sm:px-8 md:pb-20 md:pt-16">
                <p className="font-display text-lg italic text-primary-800">
                  {w.eyebrow}
                  {b.location && <span className="mx-2" aria-hidden="true">·</span>}
                  {b.location && <span>{b.location}</span>}
                </p>
                <Reveal effect="fade-up">
                  <h1 className="mx-auto mt-4 max-w-3xl break-words font-display text-5xl font-medium leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                </Reveal>
                <div className="mx-auto mt-8 flex max-w-md flex-wrap justify-center gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg bg-primary-700 px-6 text-base font-semibold text-white transition-colors hover:bg-primary-800"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg border-2 border-primary-700 px-6 text-base font-semibold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <BusinessPicture index={0}>
                  {p => p.image && (
                    <div className="mt-10 rounded-[2rem] border-2 border-dashed border-primary-700/40 bg-primary-50 p-3 shadow-xl shadow-secondary-900/10 sm:p-4">
                      <div className="relative aspect-[4/3] overflow-hidden rounded-[1.5rem] bg-primary-100 sm:aspect-[16/9]">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 1024px) 64rem, 100vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    </div>
                  )}
                </BusinessPicture>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
