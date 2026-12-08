import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section
      aria-labelledby="not-found-heading"
      className="mx-auto mt-12 max-w-4xl border-y border-ink py-14"
    >
      <div className="grid gap-8 md:grid-cols-[0.42fr_1fr] md:items-center">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
            Error / Page not found
          </p>
          <p className="mt-2 text-7xl font-semibold leading-none tracking-[-0.06em] text-accent">
            404
          </p>
        </div>
        <div className="border-ink md:border-l md:pl-8">
          <h1 id="not-found-heading" className="text-3xl font-semibold tracking-[-0.04em] text-ink sm:text-4xl">
            Page not found
          </h1>
          <p className="mt-2.5 max-w-md text-sm leading-6 text-ink-muted">
            The address may be wrong, or this drop has moved. No claim or active hold has been affected.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block rounded-full bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
          >
            Return to drops
          </Link>
        </div>
      </div>
    </section>
  );
}
