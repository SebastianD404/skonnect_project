import { SkeletonBar } from "../components/AdminSkeletonPrimitives";

const schedules = Array.from({ length: 2 }, (_, index) => index);

export default function TermSchedulesLoading() {
  return (
    <main
      role="status"
      aria-label="Loading term schedules"
      className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 bg-slate-50/60 pb-12 sm:gap-8"
    >
      <header className="space-y-2">
        <SkeletonBar width="w-36" height="h-3" className="rounded-full" />
        <SkeletonBar width="w-48" height="h-8" className="max-w-full" />
        <SkeletonBar width="w-[28rem]" height="h-4" className="max-w-full bg-slate-100" />
      </header>

      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-3">
            <SkeletonBar width="w-10" height="h-10" className="shrink-0 rounded-xl bg-slate-100" />
            <div className="space-y-2">
              <SkeletonBar width="w-64" height="h-5" className="max-w-full" />
              <SkeletonBar width="w-[28rem]" height="h-4" className="max-w-full bg-slate-100" />
              <SkeletonBar width="w-80" height="h-4" className="max-w-full bg-slate-100" />
            </div>
          </div>
          <SkeletonBar width="w-24" height="h-7" className="rounded-full bg-slate-100" />
        </div>

        <div className="space-y-3">
          {schedules.map((schedule) => (
            <article key={schedule} className="space-y-4 rounded-xl border border-slate-200 p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <SkeletonBar width="w-52" height="h-5" className="max-w-full" />
                  <SkeletonBar width="w-16" height="h-5" className="rounded-full bg-slate-100" />
                </div>
                <SkeletonBar width="w-9" height="h-9" className="rounded-lg bg-slate-100" />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {[0, 1].map((field) => (
                  <div key={field} className="space-y-2">
                    <SkeletonBar width={field === 0 ? "w-20" : "w-36"} height="h-3" className="bg-slate-100" />
                    <SkeletonBar width="w-full" height="h-11" className="rounded-xl bg-slate-100" />
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="space-y-2">
              <SkeletonBar width="w-32" height="h-3" className="bg-slate-100" />
              <SkeletonBar width="w-32" height="h-10" className="rounded-xl bg-slate-100" />
            </div>
            <div className="space-y-2">
              <SkeletonBar width="w-16" height="h-3" className="bg-slate-100" />
              <SkeletonBar width="w-44" height="h-10" className="rounded-xl bg-slate-100" />
            </div>
            <SkeletonBar width="w-28" height="h-10" className="rounded-xl" />
          </div>
          <SkeletonBar width="w-48" height="h-11" className="rounded-xl" />
        </div>
      </section>
      <span className="sr-only">Loading academic term schedules…</span>
    </main>
  );
}
