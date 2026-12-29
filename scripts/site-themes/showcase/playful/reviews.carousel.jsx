// label: Reviews in a swipeable row of rounded cards
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-accent-100 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.reviews_title}</h2>
              <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.reviews_lead}</p>
            </div>
            <Testimonials layout="carousel" className="mt-12 md:mt-14">
              {t => (
                <figure className="flex h-full flex-col rounded-3xl bg-white p-6 shadow-md shadow-primary-900/5 sm:p-7">
                  <div className="flex items-center gap-3">
                    {t.avatar ? (
                      <div className="w-12 shrink-0 rotate-3 overflow-hidden rounded-full ring-4 ring-accent-100">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="48px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 rotate-3 items-center justify-center rounded-full bg-primary-700 font-display text-xl font-bold text-white">{t.initial}</span>
                    )}
                    <p className="min-w-0">
                      <span className="block font-bold text-secondary-900 break-words">{t.name}</span>
                      {t.source && <span className="block text-sm text-secondary-900/80">{t.source}</span>}
                    </p>
                  </div>
                  <blockquote className="mt-5 flex-1 text-lg leading-relaxed text-secondary-900 text-pretty break-words">{t.quote}</blockquote>
                  {t.rating && (
                    <span className="mt-6 inline-flex items-center gap-1 self-start rounded-full bg-primary-50 px-3 py-1.5 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                      <Icon name="star" size="xs" className="text-accent-600" />
                      {t.rating}/5
                    </span>
                  )}
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
