import { SkeletonBar } from "../components/AdminSkeletonPrimitives";

const rows = Array.from({ length: 6 }, (_, index) => index);

export default function SkeapWaitlistSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading SKEAP waitlist"
      className="mx-auto flex w-full max-w-7xl flex-col gap-6 animate-pulse motion-reduce:animate-none pb-12"
    >
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="max-w-2xl space-y-2">
          <SkeletonBar width="w-44" height="h-3" className="rounded-full" />
          <SkeletonBar width="w-56" height="h-8" className="max-w-full" />
          <SkeletonBar width="w-[32rem]" height="h-4" className="max-w-full bg-slate-100" />
          <SkeletonBar width="w-80" height="h-4" className="max-w-full bg-slate-100" />
        </div>
        <div className="flex shrink-0 items-center gap-3 self-start rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex items-baseline gap-1">
            <SkeletonBar width="w-7" height="h-6" />
            <SkeletonBar width="w-2" height="h-5" className="bg-slate-100" />
            <SkeletonBar width="w-7" height="h-6" />
          </div>
          <SkeletonBar width="w-20" height="h-3" className="bg-slate-100" />
          <SkeletonBar width="w-12" height="h-6" className="rounded-full bg-slate-100" />
          <SkeletonBar width="w-28" height="h-6" className="rounded-full bg-slate-100" />
        </div>
      </header>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col items-center justify-between gap-4 border-b border-slate-100 bg-slate-50/50 p-4 sm:flex-row sm:pr-6">
          <SkeletonBar width="w-full sm:w-80" height="h-10" className="rounded-full bg-white ring-1 ring-slate-200" />
          <SkeletonBar width="w-full sm:w-36" height="h-10" className="rounded-xl" />
        </div>

        <div className="flex flex-col gap-3 p-4 md:hidden">
          {rows.map((row) => (
            <article key={row} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex min-w-0 items-start gap-3">
                <SkeletonBar width="w-10" height="h-10" className="shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBar width="w-36" height="h-4" className="max-w-full" />
                  <SkeletonBar width="w-48" height="h-3" className="max-w-full bg-slate-100" />
                  <SkeletonBar width="w-24" height="h-6" className="rounded-full bg-slate-100" />
                </div>
              </div>
              <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                <SkeletonBar width="w-40" height="h-3" className="max-w-full" />
                <SkeletonBar width="w-52" height="h-3" className="max-w-full bg-slate-100" />
                <SkeletonBar width="w-32" height="h-3" className="bg-slate-100" />
              </div>
              <div className="flex justify-end border-t border-slate-100 pt-3">
                <SkeletonBar width="w-8" height="h-8" className="rounded-lg" />
              </div>
            </article>
          ))}
        </div>

        <div className="hidden w-full overflow-x-auto whitespace-nowrap md:block">
          <table className="w-full border-collapse whitespace-nowrap text-left text-sm">
            <thead className="h-11 bg-[#0B3B52]">
              <tr>
                {["w-20", "w-24", "w-32", "w-20", "w-20"].map((width, column) => (
                  <th key={column} className="px-6">
                    <SkeletonBar width={width} height="h-3" className="rounded-full bg-white/20" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {rows.map((row) => (
                <tr key={row} className="align-top">
                  <td className="px-6 py-4">
                    <SkeletonBar width="w-10" height="h-6" />
                  </td>
                  <td className="px-6 py-4">
                    <div className="space-y-2">
                      <SkeletonBar width="w-36" height="h-4" />
                      <SkeletonBar width="w-44" height="h-3" className="bg-slate-100" />
                      <SkeletonBar width="w-24" height="h-6" className="rounded-full bg-slate-100" />
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="space-y-2">
                      <SkeletonBar width="w-32" height="h-4" />
                      <SkeletonBar width="w-44" height="h-3" className="bg-slate-100" />
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <SkeletonBar width="w-24" height="h-4" className="bg-slate-100" />
                  </td>
                  <td className="px-6 py-4 text-center">
                    <SkeletonBar width="w-8" height="h-8" className="mx-auto rounded-lg" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-4">
            <SkeletonBar width="w-32" height="h-4" className="bg-slate-100" />
            <SkeletonBar width="w-24" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBar width="w-16" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
            <SkeletonBar width="w-24" height="h-4" className="bg-slate-100" />
            <SkeletonBar width="w-16" height="h-8" className="rounded-lg bg-white ring-1 ring-slate-200" />
          </div>
        </div>
      </section>
      <span className="sr-only">Loading waitlist records…</span>
    </main>
  );
}
