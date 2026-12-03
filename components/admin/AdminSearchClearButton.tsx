import { X } from "lucide-react";

export default function AdminSearchClearButton({
  query,
  onClear,
}: {
  query: string;
  onClear: () => void;
}) {
  if (!query.trim()) return null;

  return (
    <button
      type="button"
      aria-label="Clear search"
      onClick={onClear}
      className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
    >
      <X aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}
