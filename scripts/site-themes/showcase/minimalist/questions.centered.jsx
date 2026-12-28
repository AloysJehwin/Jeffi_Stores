// label: Questions in a narrow centred column
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-surface py-16 md:py-28">
          <div className="mx-auto w-full max-w-2xl px-5 sm:px-8">
            <header className="flex flex-col items-center text-center">
              <div aria-hidden="true" className="flex items-center gap-3">
                <span className="h-px w-8 bg-border-default sm:w-12" />
                <span className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                <span className="h-px w-8 bg-border-default sm:w-12" />
              </div>
              <p className="mt-6 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">{w.label.questions}</p>
              <h2 className="mt-3 font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.questions_title}</h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-foreground-secondary text-pretty">{w.questions_lead}</p>
            </header>
            <div className="mt-12 border-t border-border-default md:mt-16">
              <Accordion defaultOpen>
                <Faqs>
                  {f => (
                    <AccordionItem title={f.question}>
                      <p className="pb-2 text-base leading-relaxed text-foreground-secondary text-pretty">{f.answer}</p>
                    </AccordionItem>
                  )}
                </Faqs>
              </Accordion>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
