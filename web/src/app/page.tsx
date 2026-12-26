import Link from "next/link";

export default function HomePage() {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-app-glow px-6 py-10">

      <div className="relative mx-auto flex min-h-[85dvh] max-w-lg flex-col justify-between">
        <div className="animate-rise">
          <p className="text-sm font-semibold text-moss-600">
            Alte&apos; Budgeting
          </p>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-ink-900 sm:text-5xl">
            Fund your kind of life.
          </h1>
          <p className="mt-4 max-w-md text-lg text-ink-700">
            See what you have, decide where it goes, and let your bank fill in the rest.
          </p>
        </div>

        <div className="animate-rise-delay space-y-3 pb-6">
          <Link
            href="/login"
            className="flex w-full items-center justify-center rounded-2xl bg-ink-900 px-5 py-4 text-base font-bold text-sand-50 transition hover:bg-ink-800"
          >
            Get started
          </Link>
          <Link
            href="/demo/budget"
            prefetch={false}
            className="flex w-full items-center justify-center rounded-2xl border border-ink-900/15 bg-white px-5 py-4 text-base font-bold text-ink-900"
          >
            Try the demo
          </Link>
          <p className="text-center text-sm text-ink-600">
            The demo needs no account and uses made-up money.
          </p>
        </div>
      </div>
    </main>
  );
}
