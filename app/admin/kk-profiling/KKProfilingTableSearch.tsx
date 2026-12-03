"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import AdminSearchClearButton from "@/components/admin/AdminSearchClearButton";

type KKProfilingTableSearchContextValue = {
  query: string;
  setQuery: (query: string) => void;
  isNavigating: boolean;
  setIsNavigating: (isNavigating: boolean) => void;
};

const KKProfilingTableSearchContext = createContext<KKProfilingTableSearchContextValue | null>(null);

export function KKProfilingTableSearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [isNavigating, setIsNavigating] = useState(false);
  const updateIsNavigating = useCallback((value: boolean) => setIsNavigating(value), []);
  const contextValue = useMemo(
    () => ({ query, setQuery, isNavigating, setIsNavigating: updateIsNavigating }),
    [query, isNavigating, updateIsNavigating],
  );

  return (
    <KKProfilingTableSearchContext.Provider value={contextValue}>
      {children}
    </KKProfilingTableSearchContext.Provider>
  );
}

export function useKKProfilingTableSearch() {
  return useContext(KKProfilingTableSearchContext);
}

export function KKProfilingTableSearchField() {
  const search = useKKProfilingTableSearch();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  if (!search) return null;

  const clearSearch = () => {
    search.setQuery("");
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1");
    const nextSearch = params.toString();
    if (nextSearch === searchParams.toString()) return;

    search.setIsNavigating(true);
    router.replace(`${pathname}?${nextSearch}`, { scroll: false });
  };

  return (
    <div className="relative block w-full sm:w-80">
      <label htmlFor="kk-profiling-table-search" className="sr-only">
        Filter the current profiling table
      </label>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        id="kk-profiling-table-search"
        type="search"
        value={search.query}
        onChange={(event) => search.setQuery(event.target.value)}
        placeholder="Filter by name, email, or classification..."
        title="Filters rows in the current table view"
        className="w-full rounded-full border border-slate-200 bg-white py-2 pl-10 pr-9 text-xs text-slate-700 shadow-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/10 placeholder:text-slate-400"
      />
      <AdminSearchClearButton query={search.query} onClear={clearSearch} />
    </div>
  );
}
