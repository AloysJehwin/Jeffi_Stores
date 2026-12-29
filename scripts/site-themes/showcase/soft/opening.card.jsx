// label: One large white rounded card floating on a soft band: the picture inset with rounded corners, the headline and the actions beside it; on a phone the words come first, the picture under them
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 px-4 py-8 text-secondary-900 sm:px-8 md:py-14">
              <BusinessPicture index={0}>
                {p => (
                  <div className={p.image ? "mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-primary-900/5 md:grid-cols-2" : "mx-auto max-w-4xl rounded-[2rem] bg-white text-center shadow-xl shadow-primary-900/5"}>
                    <div className={p.image ? "flex flex-col justify-center px-6 pb-3 pt-8 sm:px-10 sm:pt-10 md:py-12" : "px-6 py-12 sm:px-12 md:py-16"}>
                      <Reveal effect="fade-up">
                        <h1 className="break-words font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl text-balance">{w.headline}</h1>
                        <p className={p.image ? "mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty" : "mx-auto mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty"}>{w.lead}</p>
                      </Reveal>
                      <div className={p.image ? "mt-8 flex flex-wrap gap-3" : "mt-8 flex flex-wrap justify-center gap-3"}>
                        <Link
                          href={w.reach.href}
                          target={w.reach.target}
                          className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-6 text-base font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto"
                        >
                          <Icon name={w.reach.icon} size="sm" />
                          {w.cta}
                        </Link>
                        <Link
                          href="#services"
                          className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-primary-50 px-6 text-base font-semibold text-primary-700 transition-shadow hover:shadow-md hover:shadow-primary-900/5 sm:grow-0 sm:basis-auto"
                        >
                          {w.cta2}
                        </Link>
                      </div>
                      <p className={p.image ? "mt-7 flex flex-wrap gap-2" : "mt-7 flex flex-wrap justify-center gap-2"}>
                        <span className="rounded-full bg-primary-50 px-3.5 py-1 text-sm font-medium text-primary-700">{w.eyebrow}</span>
                        {b.location && <span className="rounded-full bg-primary-50 px-3.5 py-1 text-sm font-medium text-primary-700">{b.location}</span>}
                      </p>
                    </div>
                    {p.image && (
                      <div className="p-3 sm:p-4 md:order-first">
                        <div className="relative aspect-[16/9] overflow-hidden rounded-[1.5rem] bg-primary-50 md:aspect-auto md:h-full md:min-h-[26rem]">
                          <div className="absolute inset-0">
                            <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 50vw, 100vw" priority className="h-full w-full object-cover" />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </BusinessPicture>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
