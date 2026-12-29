// label: The work hung as in a gallery on a light page: tall pictures large and small in turn, the second of each pair set lower, with small captions
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-surface py-20 text-secondary-900 md:py-28">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.work_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
              {w.work_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.work_lead}</p>}
            </div>
            <Work limit={6} className="mt-14 grid grid-cols-2 items-start gap-x-4 gap-y-10 sm:mt-16 sm:gap-x-6 md:grid-cols-12 md:gap-x-10 md:gap-y-16">
              {item => (
                <figure className="min-w-0 even:mt-12 last:odd:col-span-2 last:odd:mx-auto last:odd:w-1/2 md:w-full md:col-span-5 md:[&:nth-child(4n+1)]:col-span-7 md:[&:nth-child(4n+4)]:col-span-7 md:even:mt-20 md:last:odd:col-span-12 md:last:odd:mx-auto md:last:odd:w-5/12">
                  <Image src={item.image} alt={item.title} aspect="4:5" sizes="(min-width: 768px) 45vw, 50vw" className="w-full" />
                  {(item.title || item.link) && (
                    <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-x-4">
                      {item.title && <span aria-hidden="true" className="min-w-0 break-words py-2 text-xs font-medium uppercase tracking-[0.24em] text-secondary-900/90">{item.title}</span>}
                      {item.link && (
                        <Link href={item.link} target="_blank" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium uppercase tracking-[0.24em] text-primary-700 underline decoration-primary-700/40 underline-offset-8 transition-colors hover:decoration-primary-700">
                          {w.label.viewProject}
                          <Icon name="arrow-up-right" size="xs" className="rtl:-scale-x-100" />
                        </Link>
                      )}
                    </figcaption>
                  )}
                </figure>
              )}
            </Work>
          </div>
        </section>
      )}
    </Words>
  )
}
