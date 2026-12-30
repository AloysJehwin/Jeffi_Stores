// label: Reviews as speech bubbles with the name and rating under each
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-accent-100 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-5xl">
            <div className="max-w-2xl">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.reviews_title}</h2>
              <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.reviews_lead}</p>
            </div>
            <Testimonials className="mt-12 grid grid-cols-1 gap-x-8 gap-y-10 md:mt-16 md:grid-cols-2 md:gap-y-12">
              {t => (
                <figure className="flex flex-col md:last:odd:col-span-2">
                  <div className="relative flex-1 rounded-3xl bg-white px-6 pb-7 pt-6 shadow-md shadow-primary-900/5 sm:px-8">
                    <blockquote className="text-lg font-medium leading-relaxed text-secondary-900 text-pretty break-words">{t.quote}</blockquote>
                    <span aria-hidden="true" className="absolute -bottom-2.5 start-10 h-6 w-6 rotate-45 rounded-sm bg-white" />
                  </div>
                  <figcaption className="mt-5 flex items-center gap-3 ps-6">
                    {t.avatar ? (
                      <div className="w-11 shrink-0 overflow-hidden rounded-full ring-2 ring-white">
                        <Image src={t.avatar} alt="" aspect="1:1" sizes="44px" />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 -rotate-6 items-center justify-center rounded-full bg-accent-400 font-display text-lg font-bold text-secondary-900 shadow-sm shadow-primary-900/10">{t.initial}</span>
                    )}
                    <div className="min-w-0">
                      <span className="block font-bold text-secondary-900 break-words">{t.name}</span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secondary-900/80">
                        {t.source && <span>{t.source}</span>}
                        {t.rating && (
                          <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}>
                            <Icon name="star" size="xs" className="text-accent-600" />
                            {t.rating}/5
                          </span>
                        )}
                      </span>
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
