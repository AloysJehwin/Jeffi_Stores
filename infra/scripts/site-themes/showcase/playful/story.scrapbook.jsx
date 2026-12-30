// label: The story beside a taped, tilted instant photo like a scrapbook page
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <BusinessPicture index={1}>
              {p => (
                <section id="about" className="bg-white px-5 py-20 sm:px-8 md:py-28">
                  <div className={p.image ? "mx-auto flex max-w-6xl flex-col gap-14 md:flex-row md:items-center md:gap-16 lg:gap-24" : "mx-auto max-w-3xl"}>
                    {p.image && (
                      <figure className="relative mx-auto w-[78%] max-w-sm shrink-0 -rotate-3 rounded-2xl bg-white p-3 pb-4 shadow-xl shadow-primary-900/15 ring-1 ring-primary-900/5 md:mx-0 md:w-[40%] md:max-w-none">
                        <span aria-hidden="true" className="absolute inset-x-0 -top-4 z-10 mx-auto h-8 w-28 rotate-3 rounded-md bg-accent-400/70" />
                        <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 768px) 38vw, 80vw" className="rounded-xl" />
                        <figcaption className="mt-3 px-1 text-center font-display text-base font-bold text-secondary-900 break-words">{b.name}</figcaption>
                      </figure>
                    )}
                    <div className="min-w-0 md:flex-1">
                      <span aria-hidden="true" className={p.image ? "hidden" : "mb-8 block h-8 w-28 -rotate-3 rounded-md bg-accent-400/70"} />
                      <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.story_title}</h2>
                      <p className="mt-6 max-w-prose whitespace-pre-line text-lg leading-relaxed text-secondary-900/80 text-pretty">{w.story_text}</p>
                    </div>
                  </div>
                </section>
              )}
            </BusinessPicture>
          )}
        </Business>
      )}
    </Words>
  )
}
