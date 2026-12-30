// label: One review large on a rounded card, its rating on a tilted sticker
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-4xl">
            <h2 className="mx-auto max-w-2xl text-center font-display text-3xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-4xl">{w.reviews_title}</h2>
            <Testimonials limit={1} minRating={4} layout="list" className="mt-16 md:mt-20">
              {t => (
                <figure className="relative rounded-[2.5rem] bg-white px-6 pb-10 pt-14 shadow-xl shadow-primary-900/10 sm:px-12 md:rounded-[3rem] md:px-16 md:pb-14 md:pt-16">
                  {t.rating && (
                    <span className="absolute -top-9 end-5 flex h-24 w-24 rotate-12 items-center justify-center rounded-full bg-white shadow-lg shadow-primary-900/15 ring-4 ring-accent-400 md:-top-11 md:end-10 md:h-28 md:w-28">
                      <span className="inline-flex items-center gap-1 font-display text-xl font-bold text-secondary-900 md:text-2xl" aria-label={`${w.label.rated} ${t.rating}/5`}>
                        <Icon name="star" size="xs" className="text-accent-600" />
                        {t.rating}/5
                      </span>
                    </span>
                  )}
                  <Icon name="quote" size="xl" className="text-primary-300" />
                  <blockquote className="mt-4 font-display text-2xl font-bold leading-snug text-secondary-900 text-pretty break-words sm:text-3xl md:text-4xl">{t.quote}</blockquote>
                  <figcaption className="mt-8 flex items-center gap-4">
                    {t.avatar ? (
                      <div className="w-14 shrink-0 -rotate-3 overflow-hidden rounded-2xl ring-4 ring-primary-50">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="56px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-14 w-14 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-accent-400 font-display text-2xl font-bold text-secondary-900">{t.initial}</span>
                    )}
                    <div className="min-w-0">
                      <span className="block font-display text-lg font-bold text-secondary-900 break-words">{t.name}</span>
                      {t.source && <span className="block text-sm text-secondary-900/80">{t.source}</span>}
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
