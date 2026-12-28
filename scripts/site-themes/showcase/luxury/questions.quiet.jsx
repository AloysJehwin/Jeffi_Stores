// label: Questions in a narrow centred column of folding rows between thin rules on a dark band, the first one open
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-secondary-900 py-20 text-white md:py-28">
          <div className="mx-auto max-w-2xl px-5 sm:px-8">
            <div className="text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.questions_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-300" />
              {w.questions_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.questions_lead}</p>}
            </div>
            <Faqs className="mt-12 border-t border-primary-300/40 md:mt-14">
              {(f, i) => (
                <details open={i === 0} className="group border-b border-primary-300/40">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-4 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words font-display text-lg font-normal leading-snug sm:text-xl text-balance">{f.question}</span>
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center text-primary-300 transition-transform group-open:rotate-45">
                      <Icon name="plus" size="sm" />
                    </span>
                  </summary>
                  <div className="pb-7 pe-14 text-base leading-relaxed text-white/90 text-pretty">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
