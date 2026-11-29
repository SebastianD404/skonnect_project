import { SkeletonBar } from "../components/AdminSkeletonPrimitives";

const classificationRows = Array.from({ length: 5 }, (_, index) => index);
const tableRows = Array.from({ length: 6 }, (_, index) => index);

export default function RegistryRouteSkeleton({
  showFilters = false,
}: {
  showFilters?: boolean;
}) {
  return (
    <main
      role="status"
      aria-label="Loading youth registry"
      className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 pb-12 sm:gap-8"
    >
      <header className="space-y-2">
        <SkeletonBar width="w-56" height="h-8" />
        <SkeletonBar width="w-96" height="h-4" className="max-w-full bg-slate-100" />
      </header>

      <section className="grid grid-cols-1 gap-3 sm:gap-5 md:grid-cols-[minmax(220px,0.8fr)_minmax(0,2fr)]">
        <div className="rounded-2xl bg-[#062433] p-5 text-white shadow-sm sm:p-6">
          <div className="flex items-center justify-between">
            <SkeletonBar width="w-28" height="h-3" className="bg-white/15" />
            <SkeletonBar width="w-9" height="h-9" className="rounded-full bg-white/15" />
          </div>
          <SkeletonBar width="w-28" height="h-10" className="mt-4 bg-white/20" />
          <SkeletonBar width="w-36" height="h-3.5" className="mt-2 bg-white/15" />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-4">
            <SkeletonBar width="w-44" height="h-5" />
            <SkeletonBar width="w-28" height="h-4" className="bg-slate-100" />
          </div>
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {classificationRows.map((row) => (
              <div key={row} className="flex min-w-0 items-center gap-2">
                <SkeletonBar width="w-32" height="h-3" className="shrink-0 bg-slate-100" />
                <SkeletonBar width="w-full" height="h-1.5" className="rounded-full bg-slate-100" />
                <SkeletonBar width="w-10" height="h-3" className="shrink-0 bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/50 p-4 sm:flex-row sm:items-center">
          <SkeletonBar width="w-full sm:w-72" height="h-10" className="rounded-full bg-white ring-1 ring-slate-200" />
          {showFilters ? (
            <SkeletonBar width="w-24" height="h-9" className="rounded-xl bg-white ring-1 ring-slate-200" />
          ) : null}
        </div>

        <div className="flex flex-col gap-3 p-3 md:hidden">
          {tableRows.map((row) => (
            <article key={row} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBar width="w-36" height="h-4" className="max-w-full" />
                  <SkeletonBar width="w-48" height="h-3" className="max-w-full bg-slate-100" />
                </div>
                <SkeletonBar width="w-24" height="h-6" className="shrink-0 rounded-full bg-slate-100" />
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                {Array.from({ length: 3 }, (_, field) => (
                  <div key={field} className="space-y-2">
                    <SkeletonBar width="w-16" height="h-2.5" className="bg-slate-100" />
                    <SkeletonBar width="w-24" height="h-3" />
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <SkeletonBar width="w-8" height="h-8" className="rounded-full" />
                <SkeletonBar width="w-8" height="h-8" className="rounded-full" />
              </div>
            </article>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead className="h-11 bg-[#0B3B52]">
              <tr>
                {["w-20", "w-24", "w-28", "w-20", "w-24", "w-20"].map((width, column) => (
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
                    <div className="flex justify-center gap-2">
                      <SkeletonBar width="w-8" height="h-8" className="rounded-full" />
                      <SkeletonBar width="w-8" height="h-8" className="rounded-full" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200/80 bg-slate-50/50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center justify-between gap-4 sm:justify-start">
            <SkeletonBar width="w-32" height="h-4" className="bg-slate-100" />
            <SkeletonBar width="w-24" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
          </div>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <SkeletonBar width="w-16" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
            <SkeletonBar width="w-24" height="h-4" className="bg-slate-100" />
            <SkeletonBar width="w-16" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
          </div>
        </div>
      </section>
      <span className="sr-only">Loading registry records…</span>
    </main>
  );
}
