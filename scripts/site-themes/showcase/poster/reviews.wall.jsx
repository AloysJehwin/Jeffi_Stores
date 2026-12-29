// label: Reviews as a wall of solid blocks in turning colours, loud, bright and light, on a dark band; one to a row on a phone, two from small screens and three on wide ones, the last row always closed
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-secondary-900 px-5 py-16 text-white sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-accent-400 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.reviews_lead}</p>}
            </header>
            <Testimonials limit={6} className="mt-10 flex flex-wrap gap-2 sm:gap-3 md:mt-14">
              {t => (
                <figure className="flex min-w-0 grow basis-full flex-col justify-between gap-8 bg-accent-400 p-6 text-secondary-900 sm:basis-[45%] sm:p-8 lg:basis-[30%] max-lg:[&:nth-child(3n+2)]:bg-primary-700 max-lg:[&:nth-child(3n+2)]:text-white max-lg:[&:nth-child(3n)]:bg-surface lg:even:bg-primary-700 lg:even:text-white lg:[&:nth-child(4n+3)]:bg-surface">
                  <blockquote>
                    <p className="break-words text-xl/[1.45] font-semibold sm:text-2xl/[1.4] text-pretty">{t.quote}</p>
                  </blockquote>
                  <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t-4 border-current pt-5">
                    {t.avatar ? (
                      <div className="w-12 shrink-0">
                        <Image src={t.avatar} alt="" aspect="1:1" fit="cover" sizes="48px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center bg-secondary-900 font-display text-2xl/[1] font-normal uppercase text-accent-400">{t.initial}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <cite className="block break-words font-display text-xl/[1.1] font-normal not-italic uppercase tracking-wide">{t.name}</cite>
                      {t.source && <span className="mt-0.5 block text-sm opacity-90">{t.source}</span>}
                    </span>
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 bg-secondary-900 px-2.5 py-1.5 text-sm font-semibold text-white" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-400" />
                        {t.rating}/5
                      </span>
                    )}
                  </figcaption>
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
