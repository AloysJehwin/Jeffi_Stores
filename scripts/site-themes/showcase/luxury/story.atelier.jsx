// label: The story in a narrow column beside a tall picture on a light page, its first line in spaced capitals; without a picture it stands centred alone
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="about" className="bg-surface py-20 text-secondary-900 md:py-28">
          <BusinessPicture index={1}>
            {p => (
              <div className={p.image ? "mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 md:grid-cols-12 md:items-center md:gap-10 lg:gap-16" : "mx-auto max-w-2xl px-5 text-center sm:px-8"}>
                <div className={p.image ? "md:col-span-6 lg:col-span-5 lg:col-start-2" : "w-full"}>
                  <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.story_title}</h2>
                  <span aria-hidden="true" className={p.image ? "mt-6 block h-px w-12 bg-primary-700" : "mx-auto mt-6 block h-px w-12 bg-primary-700"} />
                  <p className="mx-auto mt-8 max-w-prose whitespace-pre-line break-words text-base leading-loose text-secondary-900/90 sm:text-lg text-pretty first-line:uppercase first-line:tracking-[0.16em] first-line:text-secondary-900">{w.story_text}</p>
                </div>
                {p.image && (
                  <div className="md:col-span-6 lg:col-span-5 lg:col-start-8">
                    <Image src={p.image} alt={p.alt} aspect="3:4" sizes="(min-width: 768px) 40vw, 100vw" className="w-full" />
                  </div>
                )}
              </div>
            )}
          </BusinessPicture>
        </section>
      )}
    </Words>
  )
}
