import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section
      aria-labelledby="not-found-heading"
      className="mx-auto mt-12 max-w-5xl border-y border-ink py-16"
    >
      <div className="grid gap-10 md:grid-cols-[0.42fr_1fr] md:items-center">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Error / Page not found
          </p>
          <p className="mt-2 text-8xl font-semibold leading-none tracking-[-0.03em] text-accent">
            404
          </p>
        </div>
        <div className="border-ink md:border-l md:pl-10">
          <h1 id="not-found-heading" className="text-4xl font-semibold leading-[1.05] tracking-[-0.025em] text-ink sm:text-5xl">
            This edition isn&apos;t in the{' '}
            <span className="font-serif font-normal italic">archive.</span>
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-ink-muted">
            The address may be wrong, or this page may have moved. No claim or active hold has been affected.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-5">
            <Link
              to="/"
              className="inline-block rounded-full bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
            >
              Return to drops
            </Link>
            <Link
              to="/?status=UPCOMING"
              className="text-xs font-semibold text-ink underline decoration-accent-detail decoration-2 underline-offset-4 hover:text-accent-detail"
            >
              View upcoming editions
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
