// label: Reviews on loud solid cards in a row to swipe across a bright band, the rating on top of each card and the person's picture or initial under a thick rule
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-700 py-16 text-white md:py-24">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.reviews_lead}</p>}
            </header>
            <Testimonials layout="carousel" itemClassName="w-[85%] sm:w-[60%] md:w-[45%] lg:w-[32%]" className="mt-10 md:mt-14">
              {t => (
                <figure className="flex h-full flex-col bg-accent-400 p-6 text-secondary-900 sm:p-8">
                  {t.rating && (
                    <span className="inline-flex items-center gap-1.5 self-start text-base font-semibold" aria-label={`${w.label.rated} ${t.rating}/5`}>
                      <Icon name="star" size="xs" className="text-secondary-900" />
                      {t.rating}/5
                    </span>
                  )}
                  <blockquote className="mt-4 flex-1 first:mt-0">
                    <p className="break-words text-lg/[1.5] font-semibold sm:text-xl/[1.45] text-pretty">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-8 flex items-center gap-3 border-t-4 border-secondary-900 pt-5">
                    {t.avatar ? (
                      <div className="w-12 shrink-0">
                        <Image src={t.avatar} alt="" aspect="1:1" fit="cover" sizes="48px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center bg-secondary-900 font-display text-2xl/[1] font-normal uppercase text-accent-400">{t.initial}</span>
                    )}
                    <span className="min-w-0">
                      <cite className="block break-words font-display text-xl/[1.1] font-normal not-italic uppercase tracking-wide">{t.name}</cite>
                      {t.source && <span className="mt-0.5 block text-sm text-secondary-900/90">{t.source}</span>}
                    </span>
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
