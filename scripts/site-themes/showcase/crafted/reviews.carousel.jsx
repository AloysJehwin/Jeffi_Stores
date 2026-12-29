// label: Reviews on soft paper cards in a row to swipe, each signed with the person's picture or initial
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials layout="carousel" itemClassName="w-[85%] sm:w-[60%] md:w-[44%] lg:w-[32%]" className="mt-10 md:mt-12">
              {t => (
                <figure className="flex h-full flex-col rounded-2xl rounded-ss-[2rem] bg-surface p-6 shadow-md shadow-secondary-900/5 sm:p-7">
                  <blockquote className="flex-1 break-words font-display text-lg leading-relaxed text-pretty">{t.quote}</blockquote>
                  <figcaption className="mt-6 flex items-center gap-3 border-t border-dashed border-primary-700/30 pt-4">
                    {t.avatar ? (
                      <div className="w-11 shrink-0 overflow-hidden rounded-full">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="44px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 font-display text-lg text-white">{t.initial}</span>
                    )}
                    <div className="min-w-0">
                      <cite className="block break-words font-semibold not-italic">{t.name}</cite>
                      {(t.source || t.rating) && (
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-secondary-900/90">
                          {t.source && <span>{t.source}</span>}
                          {t.rating && (
                            <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                              <Icon name="star" size="xs" className="text-accent-600" />
                              {t.rating}/5
                            </span>
                          )}
                        </span>
                      )}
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
