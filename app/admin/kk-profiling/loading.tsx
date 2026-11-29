import { SkeletonBar } from "../components/AdminSkeletonPrimitives";

const metricCards = Array.from({ length: 5 }, (_, index) => index);
const tableRows = Array.from({ length: 6 }, (_, index) => index);
const headers = ["w-20", "w-20", "w-28", "w-16", "w-20", "w-20", "w-16"];

export default function AdminKKProfilingLoading() {
  return (
    <main
      role="status"
      aria-label="Loading KK profiling registrations"
      className="mx-auto flex w-full max-w-7xl flex-col gap-6 pb-12 text-slate-950 sm:gap-8"
    >
      <header className="mb-6 space-y-2">
        <SkeletonBar width="w-64" height="h-3" className="rounded-full" />
        <SkeletonBar width="w-64" height="h-8" className="max-w-full" />
        <SkeletonBar width="w-80" height="h-4" className="max-w-full bg-slate-100" />
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {metricCards.map((card) => (
          <article key={card} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <SkeletonBar width="w-28" height="h-3" className="max-w-[75%] rounded-full bg-slate-100" />
              <SkeletonBar width="w-9" height="h-9" className="shrink-0 rounded-full bg-slate-100" />
            </div>
            <SkeletonBar width="w-14" height="h-8" className="mt-4" />
            <SkeletonBar width="w-28" height="h-3" className="mt-2 bg-slate-100" />
          </article>
        ))}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-5 py-4 sm:flex-row sm:items-center">
          <SkeletonBar width="w-full sm:w-80" height="h-10" className="rounded-full bg-white ring-1 ring-slate-200" />
          <SkeletonBar width="w-36" height="h-4" className="bg-slate-100" />
        </div>

        <div className="flex flex-col gap-3 p-4 md:hidden">
          {tableRows.map((row) => (
            <article key={row} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBar width="w-36" height="h-4" className="max-w-full" />
                  <SkeletonBar width="w-48" height="h-3" className="max-w-full bg-slate-100" />
                </div>
                <SkeletonBar width="w-20" height="h-6" className="shrink-0 rounded-full bg-slate-100" />
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                {[0, 1, 2].map((field) => (
                  <div key={field} className="space-y-2">
                    <SkeletonBar width="w-16" height="h-2.5" className="bg-slate-100" />
                    <SkeletonBar width="w-24" height="h-3" />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <SkeletonBar width="w-24" height="h-3" className="bg-slate-100" />
                <SkeletonBar width="w-20" height="h-9" className="rounded-lg" />
              </div>
            </article>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[850px] border-collapse text-left text-sm">
            <thead className="h-11 bg-[#0B3B52]">
              <tr>
                {headers.map((width, column) => (
                  <th key={column} className="px-4">
                    <SkeletonBar width={width} height="h-3" className="rounded-full bg-white/20" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tableRows.map((row) => (
                <tr key={row} className="h-[68px]">
                  <td className="px-4 py-3">
                    <div className="space-y-2">
                      <SkeletonBar width="w-32" height="h-3.5" />
                      <SkeletonBar width="w-28" height="h-3" className="bg-slate-100" />
                    </div>
                  </td>
                  {[0, 1, 2].map((cell) => (
                    <td key={cell} className="px-4 py-3">
                      <SkeletonBar width={cell === 1 ? "w-28" : "w-20"} height="h-3.5" />
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <SkeletonBar width="w-24" height="h-6" className="rounded-full bg-slate-100" />
                  </td>
                  <td className="px-4 py-3">
                    <SkeletonBar width="w-24" height="h-3.5" className="bg-slate-100" />
                  </td>
                  <td className="px-4 py-3">
                    <SkeletonBar width="w-16" height="h-8" className="rounded-lg" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-3.5 sm:flex-row">
          <SkeletonBar width="w-32" height="h-4" className="bg-slate-100" />
          <div className="flex items-center gap-2">
            <SkeletonBar width="w-20" height="h-8" className="rounded-full" />
            <SkeletonBar width="w-20" height="h-4" className="bg-slate-100" />
            <SkeletonBar width="w-20" height="h-8" className="rounded-full" />
          </div>
        </div>
      </section>
      <span className="sr-only">Loading profiling registration data…</span>
    </main>
  );
}
