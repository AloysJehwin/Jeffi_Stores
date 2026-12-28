// label: The story in a column with a drop cap, a captioned picture beside it when there is one
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="about" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <BusinessPicture index={1}>
            {p => (
              <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
                <div className={p.image ? "lg:col-span-7" : "lg:col-span-8 lg:col-start-3"}>
                  <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.story_title}</h2>
                  <p className="mt-8 max-w-prose whitespace-pre-line break-words text-lg leading-relaxed text-pretty first-letter:float-start first-letter:me-3 first-letter:mt-1 first-letter:font-display first-letter:text-7xl first-letter:font-bold first-letter:leading-[0.8]">{w.story_text}</p>
                </div>
                {p.image && (
                  <figure className="-mx-5 sm:mx-0 lg:col-span-5 lg:pt-2">
                    <div className="relative aspect-[4/3] overflow-hidden bg-primary-100">
                      <div className="absolute inset-0">
                        <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                    {p.alt && (
                      <figcaption className="mt-3 flex gap-3 px-5 text-sm italic leading-snug text-secondary-900/90 sm:px-0">
                        <span aria-hidden="true" className="mt-2.5 h-px w-6 shrink-0 bg-secondary-900" />
                        <span className="min-w-0 break-words">{p.alt}</span>
                      </figcaption>
                    )}
                  </figure>
                )}
              </div>
            )}
          </BusinessPicture>
        </section>
      )}
    </Words>
  )
}
