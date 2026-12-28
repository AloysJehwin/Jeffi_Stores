// label: Reviews on white rounded cards in a row to swipe on a pastel band, each opening with the stars in a soft pill and closing with the person's picture or initial
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.reviews_lead}</p>}
            </div>
            <Testimonials layout="carousel" itemClassName="w-[85%] sm:w-[60%] md:w-[44%] lg:w-[32%]" className="mt-10 md:mt-12">
              {t => (
                <figure className="flex h-full flex-col rounded-3xl bg-white p-6 shadow-md shadow-primary-900/5 sm:p-7">
                  {t.rating && (
                    <span className="inline-flex items-center gap-1 self-start rounded-full bg-primary-50 px-3 py-1 text-sm font-semibold text-primary-700" aria-label={`${w.label.rated} ${t.rating}/5`}>
                      <Icon name="star" size="xs" className="text-accent-600" />
                      {t.rating}/5
                    </span>
                  )}
                  <blockquote className="mt-4 flex-1 break-words text-lg leading-relaxed text-pretty">{t.quote}</blockquote>
                  <figcaption className="mt-6 flex items-center gap-3">
                    {t.avatar ? (
                      <div className="w-11 shrink-0 overflow-hidden rounded-full">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="44px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display text-lg font-semibold text-primary-700">{t.initial}</span>
                    )}
                    <div className="min-w-0">
                      <cite className="block break-words font-semibold not-italic">{t.name}</cite>
                      {t.source && <span className="block break-words text-sm text-secondary-900/90">{t.source}</span>}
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
