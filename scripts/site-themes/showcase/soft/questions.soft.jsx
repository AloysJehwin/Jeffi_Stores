// label: Questions as white rounded cards that fold open, stacked in a calm centred column on a pastel band, the first open
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-3xl">
            <div className="text-center">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.questions_title}</h2>
              {w.questions_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.questions_lead}</p>}
            </div>
            <Faqs className="mt-10 flex flex-col gap-3 md:mt-12">
              {(f, i) => (
                <details open={i === 0} className="group rounded-3xl bg-white shadow-md shadow-primary-900/5">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-base font-semibold leading-snug sm:px-6 sm:text-lg [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words">{f.question}</span>
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-700 transition-transform group-open:rotate-45">
                      <Icon name="plus" size="sm" />
                    </span>
                  </summary>
                  <div className="max-w-prose whitespace-pre-line break-words px-5 pb-5 text-base leading-relaxed text-secondary-900/90 sm:px-6 sm:pb-6 text-pretty">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
