import { SkeletonBar } from "../components/AdminSkeletonPrimitives";

const metricCards = Array.from({ length: 5 }, (_, index) => index);
const queueCards = Array.from({ length: 5 }, (_, index) => index);
const profileFields = Array.from({ length: 9 }, (_, index) => index);

export default function SkeapApplicationsSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading SKEAP applications"
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 pb-20 text-slate-900"
    >
      <header className="space-y-2">
        <SkeletonBar width="w-36" height="h-3" className="rounded-full" />
        <SkeletonBar width="w-72" height="h-8" className="max-w-full" />
        <SkeletonBar width="w-[28rem]" height="h-4" className="max-w-full bg-slate-100" />
      </header>

      <section
        aria-label="Application status metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        {metricCards.map((card) => (
          <article key={card} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <SkeletonBar width="w-28" height="h-3" className="max-w-[75%] rounded-full" />
              <SkeletonBar width="w-9" height="h-9" className="shrink-0 rounded-full bg-slate-100" />
            </div>
            <SkeletonBar width="w-14" height="h-8" className="mt-4" />
            <SkeletonBar width="w-28" height="h-3" className="mt-2 bg-slate-100" />
          </article>
        ))}
      </section>

      <section className="grid min-h-[600px] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white lg:h-[calc(100vh-200px)] lg:grid-cols-12">
        <aside className="flex min-h-[500px] flex-col border-b border-slate-200 p-5 lg:col-span-4 lg:h-full lg:min-h-0 lg:border-b-0 lg:border-r">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <SkeletonBar width="w-32" height="h-3" className="bg-slate-100" />
                <SkeletonBar width="w-40" height="h-6" />
              </div>
              <SkeletonBar width="w-9" height="h-9" className="rounded-full" />
            </div>
            <SkeletonBar width="w-full" height="h-10" className="rounded-xl bg-slate-100" />
          </div>

          <div className="mt-4 flex-1 space-y-3">
            {queueCards.map((card) => (
              <article key={card} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3.5">
                <SkeletonBar width="w-9" height="h-9" className="shrink-0 rounded-full bg-slate-100" />
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBar width="w-36" height="h-3.5" className="max-w-full" />
                  <SkeletonBar width="w-40" height="h-3" className="max-w-full bg-slate-100" />
                  <SkeletonBar width="w-32" height="h-3" className="max-w-full bg-slate-100" />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <SkeletonBar width="w-16" height="h-3" className="bg-slate-100" />
                  <SkeletonBar width="w-20" height="h-5" className="rounded-full bg-slate-100" />
                </div>
              </article>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
            <SkeletonBar width="w-24" height="h-3" className="bg-slate-100" />
            <div className="flex gap-2">
              <SkeletonBar width="w-8" height="h-8" className="rounded-lg" />
              <SkeletonBar width="w-8" height="h-8" className="rounded-lg" />
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-5 bg-slate-50/50 p-5 lg:col-span-8 lg:h-full lg:min-h-0 lg:p-6">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div className="space-y-2">
              <SkeletonBar width="w-36" height="h-3" className="bg-slate-100" />
              <SkeletonBar width="w-56" height="h-8" className="max-w-full" />
              <SkeletonBar width="w-48" height="h-4" className="max-w-full bg-slate-100" />
            </div>
            <div className="flex flex-wrap gap-2">
              <SkeletonBar width="w-32" height="h-10" className="rounded-lg" />
              <SkeletonBar width="w-28" height="h-10" className="rounded-lg bg-slate-100" />
              <SkeletonBar width="w-40" height="h-10" className="rounded-lg" />
            </div>
          </div>

          <div className="flex items-center gap-6 border-b border-slate-200">
            <SkeletonBar width="w-16" height="h-9" className="rounded-t border-b-2 border-slate-400 bg-slate-100" />
            <SkeletonBar width="w-32" height="h-9" className="rounded-t bg-slate-100" />
            <SkeletonBar width="w-24" height="h-9" className="rounded-t bg-slate-100" />
          </div>

          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-4">
              <SkeletonBar width="w-36" height="h-5" />
              <SkeletonBar width="w-24" height="h-6" className="rounded-full bg-slate-100" />
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {profileFields.map((field) => (
                <div key={field} className="space-y-2">
                  <SkeletonBar width="w-24" height="h-3" className="bg-slate-100" />
                  <SkeletonBar width={field % 3 === 1 ? "w-32" : "w-28"} height="h-4" className="max-w-full" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </section>
      <span className="sr-only">Loading SKEAP application records…</span>
    </main>
  );
}
