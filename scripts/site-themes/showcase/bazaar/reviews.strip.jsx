// label: A dark strip with the heading at the start and a swipeable row of compact white review cards
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-secondary-900 py-12 text-white md:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials layout="carousel" itemClassName="w-[82%] sm:w-[48%] lg:w-[31%]" className="mt-8">
              {t => (
                <figure className="flex h-full flex-col rounded-lg bg-surface p-5 text-secondary-900">
                  {t.rating && (
                    <span className="inline-flex items-center gap-1 self-start text-sm font-bold text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                      <Icon name="star" size="xs" className="text-accent-600" />
                      {t.rating}/5
                    </span>
                  )}
                  <blockquote className="mt-3 flex-1 break-words text-base leading-relaxed text-pretty">{t.quote}</blockquote>
                  <figcaption className="mt-4 flex items-center gap-3 border-t border-secondary-900/10 pt-3">
                    {t.avatar ? (
                      <div className="w-10 shrink-0 overflow-hidden rounded-md">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="40px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-700 font-display text-base font-bold text-white">{t.initial}</span>
                    )}
                    <div className="min-w-0">
                      <cite className="block break-words text-sm font-bold not-italic">{t.name}</cite>
                      {t.source && <span className="block text-xs text-secondary-900/90">{t.source}</span>}
                    </div>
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
